import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useDossier, useCurrentUser } from "@/lib/store";
import { joursEntre, moisEntre, expirationParDefaut } from "@/lib/date-calc";
import {
  alertes,
  checklistEtape,
  completion,
  encaisse,
  passeportStatut,
  passeportExpirationMinimale,
  CASE_PROVISOIRE,
  ETAPES,
  formuleLabel,
  erreurServices,
  erreurPrixManuel,
  CENTRES,
  MODALITE_LABEL,
  erreurAcompteManuel,
  mad,
  prixFormule,
  type Centre,
  type Modalite,
  type Echeance,
  type Dossier,
} from "@/lib/dossier-model";
import {
  NiveauBadge,
  ClotureBadge,
  DecisionBadge,
  AutorisationBadge,
} from "@/components/dossier/badges";
import { DocumentsPanel } from "@/components/dossier/documents-panel";
import { CarteBrouillons } from "@/components/dossier/recu-brouillon";
import { ChoixFormule, type Formule } from "@/components/dossier/choix-formule";
import { ChoixModalite, type ChoixModaliteValue } from "@/components/dossier/choix-modalite";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Circle,
  FileText,
  Pencil,
  Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { TREE_FIELDS, TREE } from "@/lib/visa-rules";
import stampPassport from "@/assets/decorations/stamp-passport.png";

const ECHEANCE_LABEL: Record<Echeance, string> = {
  acompte: "Acompte, dû à l'ouverture du dossier",
  solde: "Solde, dû à la remise du dossier",
  option: "Option à la carte",
};

/** Une date ISO saisie au questionnaire se relit en français, pas en AAAA-MM-JJ. */
function formatValeur(valeur: string, type: "text" | "date") {
  if (type !== "date") return valeur;
  const d = new Date(valeur);
  return Number.isNaN(d.getTime()) ? valeur : d.toLocaleDateString("fr-FR");
}

/** Regroupe `profile.details` par nœud d'origine, en ignorant les champs laissés vides. */
function grouperDetails(details: Record<string, string> | undefined) {
  if (!details) return [];
  const groupes = new Map<string, { label: string; valeur: string }[]>();
  for (const [cle, brut] of Object.entries(details)) {
    const valeur = brut?.trim();
    if (!valeur) continue;
    const champ = TREE_FIELDS[cle];
    const groupe = champ?.groupe ?? "Autres informations";
    const ligne = {
      label: champ?.label ?? cle,
      valeur: formatValeur(valeur, champ?.type ?? "text"),
    };
    groupes.set(groupe, [...(groupes.get(groupe) ?? []), ligne]);
  }
  return [...groupes.entries()].map(([titre, lignes]) => ({ titre, lignes }));
}

/** Les champs saisis pendant la qualification, vides compris : ce sont eux qu'on corrige. */
function groupesEditables(details: Record<string, string> | undefined) {
  const groupes = new Map<string, { cle: string; label: string; type: "text" | "date" }[]>();
  for (const cle of Object.keys(details ?? {})) {
    const champ = TREE_FIELDS[cle];
    if (!champ) continue;
    groupes.set(champ.groupe, [
      ...(groupes.get(champ.groupe) ?? []),
      { cle, label: champ.label, type: champ.type },
    ]);
  }
  return [...groupes.entries()].map(([titre, champs]) => ({ titre, champs }));
}

/**
 * Ce que chaque étape affiche, et dans quel ordre. On ne montre QUE les panneaux utiles
 * à l'étape en cours : tout afficher noie l'agent sous des cartes dont il n'a pas besoin
 * maintenant. Le bouton « Tout afficher » reste là pour les cas particuliers.
 */
type Panneau =
  | "decision"
  | "jalons"
  | "client"
  | "qualif"
  | "pieces"
  | "paiements"
  | "centre"
  | "documents"
  | "notes";

const PANNEAUX_ETAPE: Record<number, Panneau[]> = {
  1: ["jalons", "client", "qualif", "notes", "paiements"],
  2: ["jalons", "client", "qualif", "notes", "paiements", "documents"],
  3: ["jalons", "centre", "notes", "client", "documents"],
  4: ["jalons", "pieces", "documents", "notes", "paiements", "client"],
  5: ["decision", "client", "notes", "pieces", "documents"],
};

/**
 * Un jalon appartient à une étape précise. Les afficher tous en même temps oblige
 * l'agent à chercher lequel le concerne : on ne montre que celui de son étape.
 */
const JALONS_ETAPE: Record<number, ("recu" | "france_visas" | "rdv")[]> = {
  1: ["recu"],
  2: ["france_visas"],
  3: ["rdv"],
  4: ["rdv"],
  5: [],
};

const TOUS_PANNEAUX: Panneau[] = [
  "decision",
  "jalons",
  "client",
  "qualif",
  "pieces",
  "paiements",
  "centre",
  "documents",
  "notes",
];

/** Valeur « pas encore répondu » dans le menu de correction (Radix Select refuse ""). */
const REPONSE_VIDE = "__a_repondre__";

/**
 * Réponses possibles d'une question de qualification : on relit l'arbre (clé du
 * nœud mémorisée avec la question) et on propose les options du nœud. `null` si
 * la question est à saisie libre, si elle a été posée à choix multiples (la
 * réponse enregistrée en regroupe plusieurs) ou si le dossier est antérieur à
 * la mémorisation du nœud : l'agent saisit alors la réponse au clavier.
 */
function reponsesPossibles(qr: Dossier["qualification"][number]): string[] | null {
  if (!qr.nodeKey) return null;
  const node = TREE[qr.nodeKey];
  if (!node?.opts || node.multi || node.fields) return null;
  const options = node.opts.map((o) => o.l);
  return options.length > 1 ? options : null;
}

/** Une ligne libellé / valeur, format partagé par les panneaux de lecture. */
function Ligne({ label, valeur }: { label: string; valeur: string | null | undefined }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border/60 pb-1.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd
        className={cn("text-sm font-medium", valeur ? "text-foreground" : "text-muted-foreground")}
      >
        {valeur || "-"}
      </dd>
    </div>
  );
}

export const Route = createFileRoute("/_app/dossiers/$id")({
  component: DossierDetail,
});

function DossierDetail() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const {
    dossier: d,
    isLoading,
    togglePiece,
    avancer,
    reculer,
    encaisser,
    changerPack,
    changerModalite,
    changerCentre,
    setDecision,
    setJalon,
    ajouterNote,
    supprimerNote,
    setUploadAutorisation,
    updateClient,
    updateOrigine,
    updateDetails,
    updateQualification,
    supprimer,
  } = useDossier(id);
  const { user: me } = useCurrentUser();
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [editOrigine, setEditOrigine] = useState<"site" | "direct" | null>(null);
  // Édition du fil des questions posées au client (correction d'une saisie).
  const [filOuvert, setFilOuvert] = useState(false);
  const [filEnEdition, setFilEnEdition] = useState<Dossier["qualification"]>([]);
  const [filEnCours, setFilEnCours] = useState(false);
  const [filErreur, setFilErreur] = useState<string | null>(null);
  const [editDetails, setEditDetails] = useState<Record<string, string>>({});
  const [editCentre, setEditCentre] = useState<Centre>(CENTRES[0]);
  const [editModalite, setEditModalite] = useState<Modalite>("comptant");
  const [editAcompte, setEditAcompte] = useState<number | null>(null);
  const [editErreur, setEditErreur] = useState<string | null>(null);
  const [editNom, setEditNom] = useState("");
  const [editTelephone, setEditTelephone] = useState("");
  const [editVille, setEditVille] = useState("");
  const [editNaissance, setEditNaissance] = useState("");
  const [editVoyageDebut, setEditVoyageDebut] = useState("");
  const [editVoyageFin, setEditVoyageFin] = useState("");
  const [editPassNumero, setEditPassNumero] = useState("");
  const [editPassDelivrance, setEditPassDelivrance] = useState("");
  const [editPassExpiration, setEditPassExpiration] = useState("");
  const [editPassLieu, setEditPassLieu] = useState("");
  const [refusOpen, setRefusOpen] = useState(false);
  const [refusMotif, setRefusMotif] = useState("");
  const [toutAfficher, setToutAfficher] = useState(false);
  // Brouillon pack / services : appliqué d'un bloc (l'échéancier est régénéré à chaque fois),
  // pas à chaque case cochée. `null` = pas de modification en cours.
  const [formuleBrouillon, setFormuleBrouillon] = useState<Formule | null>(null);
  const [formuleErreur, setFormuleErreur] = useState<string | null>(null);
  // Modalité « acompte libre » en cours de saisie (montant pas encore appliqué).
  const [modaliteBrouillon, setModaliteBrouillon] = useState<ChoixModaliteValue | null>(null);
  const [modaliteErreur, setModaliteErreur] = useState<string | null>(null);
  const [noteTexte, setNoteTexte] = useState("");
  const [noteEnCours, setNoteEnCours] = useState(false);
  const [fvRef, setFvRef] = useState("");
  const [rdvDate, setRdvDate] = useState("");

  if (!d) {
    return (
      <div className="py-16 text-center">
        <p className="text-sm text-muted-foreground">
          {isLoading ? "Chargement du dossier…" : "Dossier introuvable."}
        </p>
        {!isLoading && (
          <Link
            to="/dossiers"
            className="mt-4 inline-flex items-center gap-1 text-sm text-primary hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Retour aux dossiers
          </Link>
        )}
      </div>
    );
  }

  const c = completion(d);
  const a = alertes(d);
  const totalEncaisse = encaisse(d);
  const totalDu = d.paiements.reduce((s, p) => s + p.montant, 0);
  // Étape 6 = décision du consulat : le cycle Eiden Visa est terminé pour ce dossier,
  // on gèle les panneaux de travail (pièces, pack, encaissement) pour éviter une
  // modification accidentelle d'un dossier déjà clos.
  const cloture = d.etape === 5;
  const statutPasseport = passeportStatut(d);
  const minimumPasseport = passeportExpirationMinimale(d);
  const PASSEPORT_LABEL: Record<string, string> = {
    expire: "Passeport expiré",
    expire_pendant_sejour: "Expire pendant le séjour",
    marge_insuffisante: "Validité insuffisante",
  };
  const etapeCourante = ETAPES.find((e) => e.n === d.etape) ?? ETAPES[0];
  const checklist = checklistEtape(d);
  const restants = checklist.filter((pt) => !pt.fait).length;
  const detailsGroupes = grouperDetails(d.profile.details);
  // Les anciens dossiers portent encore ces réponses recopiées à plat dans les notes :
  // on masque ce doublon maintenant qu'un panneau dédié les affiche proprement.
  const notesAffichees = d.notes.filter(
    (n) => !n.startsWith("Informations complémentaires saisies"),
  );

  // Chaque étape met en avant ce dont l'agent a besoin À CE MOMENT : celui qui rassemble
  // les pièces (étape 2) ne cherche pas la même chose que celui qui recopie le dossier sur
  // France-Visas (étape 3). Rien n'est masqué - seul l'ordre change.
  const panneauxEtape = PANNEAUX_ETAPE[d.etape] ?? PANNEAUX_ETAPE[1]!;
  const panneaux = toutAfficher ? TOUS_PANNEAUX : panneauxEtape;
  const voir = (k: Panneau) => panneaux.includes(k);
  const rang = (k: Panneau) => {
    const i = panneaux.indexOf(k);
    return i === -1 ? 99 : i + 1;
  };
  const masques = TOUS_PANNEAUX.length - panneauxEtape.length;
  const jalonsEtape = JALONS_ETAPE[d.etape] ?? [];
  const voirJalon = (k: "recu" | "france_visas" | "rdv") => toutAfficher || jalonsEtape.includes(k);

  function openEdit() {
    setEditOrigine(d!.profile.origine ?? null);
    setEditDetails(d!.profile.details ?? {});
    setEditCentre(d!.centre);
    setEditModalite(d!.modalitePaiement);
    setEditAcompte(d!.acompteManuel);
    setEditErreur(null);
    setEditNom(d!.client.nom);
    setEditTelephone(d!.client.telephone);
    setEditVille(d!.client.ville);
    setEditNaissance(d!.client.naissance);
    setEditVoyageDebut(d!.client.voyageDebut ?? "");
    setEditVoyageFin(d!.client.voyageFin ?? "");
    setEditPassNumero(d!.client.passeportNumero ?? "");
    setEditPassDelivrance(d!.client.passeportDelivrance ?? "");
    setEditPassExpiration(d!.client.passeportExpiration ?? "");
    setEditPassLieu(d!.client.passeportLieu ?? "");
    setEditOpen(true);
  }

  async function saveEdit() {
    await updateClient(d!.id, {
      ...d!.client,
      nom: editNom.trim(),
      telephone: editTelephone.trim(),
      ville: editVille.trim(),
      naissance: editNaissance.trim(),
      voyageDebut: editVoyageDebut || null,
      voyageFin: editVoyageFin || null,
      passeportNumero: editPassNumero.trim() || null,
      passeportDelivrance: editPassDelivrance || null,
      passeportExpiration: editPassExpiration || null,
      passeportLieu: editPassLieu.trim() || null,
    });
    if (editOrigine && editOrigine !== d!.profile.origine) await updateOrigine(d!.id, editOrigine);
    await updateDetails(d!.id, editDetails);
    if (editCentre !== d!.centre) await changerCentre(d!.id, editCentre);
    // Dernier : la modalité est réservée à certains rôles et recalcule l'échéancier - si elle
    // est refusée, tout le reste est déjà enregistré et on le dit au lieu de tout perdre.
    if (editModalite !== d!.modalitePaiement || editAcompte !== d!.acompteManuel) {
      try {
        await changerModalite(d!.id, editModalite, editModalite === "libre" ? editAcompte : null);
      } catch (e) {
        setEditErreur(
          e instanceof Error
            ? `Le reste est enregistré, mais la modalité de paiement n'a pas été modifiée : ${e.message}`
            : "Le reste est enregistré, mais la modalité de paiement n'a pas été modifiée.",
        );
        return;
      }
    }
    setEditOpen(false);
  }

  async function confirmDelete() {
    setDeleting(true);
    try {
      await supprimer(d!.id);
      navigate({ to: "/dossiers" });
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/dossiers"
          className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Retour aux dossiers
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/dossiers/$id/recu" params={{ id: d.id }} target="_blank">
            <Button variant="outline" size="sm">
              <FileText className="h-3.5 w-3.5" /> Reçu client
            </Button>
          </Link>
          <Button variant="outline" size="sm" onClick={openEdit}>
            <Pencil className="h-3.5 w-3.5" /> Modifier
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="border-[var(--stop)]/40 text-[var(--stop)] hover:bg-[var(--stop-soft)]"
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 className="h-3.5 w-3.5" /> Supprimer
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <img src={stampPassport} alt="" className="mt-1 h-12 w-12 shrink-0" />
          <div>
            <div className="flex items-center gap-3">
              <h1 className="page-title">{d.client.nom}</h1>
              <NiveauBadge level={d.niveau} />
              {d.etape === 5 && <ClotureBadge />}
            </div>
            <p className="ref mt-1 text-muted-foreground">{d.id}</p>
            <p className="mt-2 text-sm text-muted-foreground">
              {d.titre} · {d.categorie}
            </p>
          </div>
        </div>
        <div className="text-sm text-muted-foreground sm:text-right">
          <div>
            Ouvert le {d.ouvertLe} par {d.agent}
          </div>
        </div>
      </div>

      {/* Dossier créé mais pas encore qualifié : on propose de reprendre la Boussole. */}
      {d.caseKey === CASE_PROVISOIRE && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--warn)] bg-[var(--warn-soft)] px-4 py-3">
          <div className="text-sm">
            <span className="font-semibold text-foreground">Qualification à compléter.</span>{" "}
            <span className="text-muted-foreground">
              Le dossier est ouvert, mais le type de visa et la liste des pièces restent à
              déterminer.
            </span>
          </div>
          <Button size="sm" variant="outline" asChild>
            <Link to="/qualification" search={{ dossier: d.id }}>
              Reprendre la qualification
            </Link>
          </Button>
        </div>
      )}

      {a.length > 0 && (
        <div className="space-y-2 border-l-2 border-[var(--stop)] pl-4">
          {a.map((msg, i) => (
            <div key={i} className="flex items-start gap-2 text-sm text-[var(--stop)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
              {msg}
            </div>
          ))}
        </div>
      )}

      {/* Où en est ce dossier, et ce que l'étape attend concrètement. */}
      <Card className="panel border-l-4 border-l-primary">
        <CardContent className="py-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-primary">
              Étape {etapeCourante.n} sur {ETAPES.length} · {etapeCourante.role}
            </div>
            <div className="ref text-muted-foreground">
              {restants === 0
                ? "Étape complète"
                : `${restants} point${restants > 1 ? "s" : ""} à traiter`}
            </div>
          </div>
          <div className="mt-1 text-base font-semibold text-foreground">{etapeCourante.label}</div>
          <p className="mt-1 text-sm text-muted-foreground">{etapeCourante.detail}</p>

          {/* Ce que cette étape attend, point par point. */}
          {checklist.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {checklist.map((pt) => (
                <li key={pt.label} className="flex items-start gap-2 text-sm">
                  {pt.fait ? (
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ok)]"
                      strokeWidth={1.5}
                    />
                  ) : (
                    <Circle
                      className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
                      strokeWidth={1.5}
                    />
                  )}
                  <span>
                    <span className={pt.fait ? "text-muted-foreground" : "text-foreground"}>
                      {pt.label}
                    </span>
                    {pt.aide && !pt.fait && (
                      <span className="block text-xs text-muted-foreground">{pt.aide}</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {/* Faire avancer le dossier sans repasser par le kanban. */}
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() => reculer(d.id)}
              disabled={d.etape <= 1}
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Étape précédente
            </Button>
            <Button size="sm" onClick={() => avancer(d.id)} disabled={d.etape >= ETAPES.length}>
              {d.etape + 1 <= ETAPES.length
                ? `Passer à l'étape ${d.etape + 1} · ${ETAPES[d.etape]!.label}`
                : "Dernière étape"}
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
            {d.etape >= ETAPES.length && (
              <span className="ref text-muted-foreground">
                Dernière étape - enregistrez la décision du consulat ci-dessous.
              </span>
            )}
            {masques > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto"
                onClick={() => setToutAfficher((v) => !v)}
              >
                {toutAfficher
                  ? "N'afficher que cette étape"
                  : `Tout afficher (${masques} panneau${masques > 1 ? "x" : ""} masqué${masques > 1 ? "s" : ""})`}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Brouillons de reçu : compteur + accès (tout se passe sur la page du reçu). */}
      <CarteBrouillons dossierId={d.id} />

      <div className="flex flex-col gap-6">
        {voir("decision") && (
          <Card className="panel" style={{ order: rang("decision") }}>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-lg">Décision du consulat</CardTitle>
                <p className="mt-1 text-xs text-muted-foreground">
                  Ce qui se passe après le dépôt - hors du contrôle d'Eiden, mais à suivre.
                </p>
              </div>
              <DecisionBadge decision={d.decision} />
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-3">
              <Button
                size="sm"
                variant={d.decision === "approuve" ? "default" : "outline"}
                className={
                  d.decision === "approuve"
                    ? ""
                    : "border-[var(--ok)]/40 text-[var(--ok)] hover:bg-[var(--ok-soft)]"
                }
                onClick={() => setDecision(d.id, "approuve")}
              >
                Visa approuvé
              </Button>
              <Button
                size="sm"
                variant={d.decision === "refuse" ? "default" : "outline"}
                className={
                  d.decision === "refuse"
                    ? "bg-[var(--stop)] hover:bg-[var(--stop)]/90"
                    : "border-[var(--stop)]/40 text-[var(--stop)] hover:bg-[var(--stop-soft)]"
                }
                onClick={() => {
                  setRefusMotif(d.decisionMotif ?? "");
                  setRefusOpen(true);
                }}
              >
                Visa refusé
              </Button>
              {d.decision !== "en_attente" && (
                <Button size="sm" variant="ghost" onClick={() => setDecision(d.id, "en_attente")}>
                  Revenir à "en attente"
                </Button>
              )}
              {d.decisionDate && (
                <span className="ref ml-auto text-muted-foreground">
                  Décision du {d.decisionDate}
                </span>
              )}
              {d.decision === "refuse" && (
                <div className="w-full border-l-2 border-[var(--stop)] pl-3">
                  <div className="text-xs font-semibold uppercase tracking-wide text-[var(--stop)]">
                    Motif du refus
                  </div>
                  <p className="mt-1 text-sm text-foreground">
                    {d.decisionMotif ||
                      "Non renseigné - à saisir, il conditionne toute nouvelle tentative."}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Démarches faites hors de l'app - l'agent les déclare, la référence fait preuve. */}
        <Card className="panel" style={{ order: rang("jalons") }}>
          <CardHeader>
            <CardTitle className="text-lg">Jalons du dossier</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              Ce qui se passe hors de l'application : remise au client, portails, centre. À cocher
              une fois réellement fait - tant que la case est vide, rien n'est acté.
            </p>
          </CardHeader>
          <CardContent className="space-y-5">
            {/* Reçu remis au client */}
            {voirJalon("recu") && (
              <div className="rounded-xl border border-border p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <Checkbox
                      checked={d.recuRemis}
                      onCheckedChange={(v) => setJalon(d.id, "recu", v === true)}
                      className="mt-0.5"
                    />
                    <div>
                      <div className="text-sm font-medium text-foreground">
                        Reçu remis au client
                      </div>
                      <div className="text-xs text-muted-foreground">Étape 2 · Réception</div>
                    </div>
                  </div>
                  {d.recuRemis ? (
                    <span className="ref text-[var(--ok)]">
                      Remis{d.recuLe ? ` le ${d.recuLe}` : ""}
                    </span>
                  ) : (
                    <span className="ref text-muted-foreground">Non remis</span>
                  )}
                </div>
                <div className="mt-3">
                  <Link to="/dossiers/$id/recu" params={{ id: d.id }} target="_blank">
                    <Button variant="outline" size="sm">
                      <FileText className="h-3.5 w-3.5" /> Ouvrir le reçu à imprimer
                    </Button>
                  </Link>
                </div>
              </div>
            )}

            {/* France-Visas */}
            {voirJalon("france_visas") && (
              <div className="rounded-xl border border-border p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <Checkbox
                      checked={d.franceVisasFait}
                      onCheckedChange={(v) =>
                        setJalon(d.id, "france_visas", v === true, { reference: fvRef })
                      }
                      className="mt-0.5"
                    />
                    <div>
                      <div className="text-sm font-medium text-foreground">
                        Dossier créé sur France-Visas
                      </div>
                      <div className="text-xs text-muted-foreground">Étape 3 · Back office</div>
                    </div>
                  </div>
                  {d.franceVisasFait ? (
                    <span className="ref text-[var(--ok)]">
                      Fait{d.franceVisasLe ? ` le ${d.franceVisasLe}` : ""}
                    </span>
                  ) : (
                    <span className="ref text-muted-foreground">À faire</span>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <div className="min-w-48 flex-1">
                    <label className="text-xs font-medium text-muted-foreground">
                      Numéro de dossier France-Visas
                    </label>
                    <Input
                      value={d.franceVisasFait ? (d.franceVisasRef ?? "") : fvRef}
                      onChange={(e) =>
                        d.franceVisasFait
                          ? setJalon(d.id, "france_visas", true, { reference: e.target.value })
                          : setFvRef(e.target.value)
                      }
                      placeholder="FRA-2026-XXXXXX"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* TLScontact / BLS */}
            {voirJalon("rdv") && (
              <div className="rounded-xl border border-border p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <Checkbox
                      checked={d.rdvPris}
                      onCheckedChange={(v) => setJalon(d.id, "rdv", v === true, { date: rdvDate })}
                      className="mt-0.5"
                      disabled={!d.franceVisasFait}
                    />
                    <div>
                      <div className="text-sm font-medium text-foreground">
                        Rendez-vous pris · {d.centre}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Étape 4 · Back office
                        {!d.franceVisasFait && " - créez d'abord le dossier sur France-Visas"}
                      </div>
                    </div>
                  </div>
                  {d.rdvPris ? (
                    <span className="ref text-[var(--ok)]">
                      Fait{d.rdvLe ? ` le ${d.rdvLe}` : ""}
                    </span>
                  ) : (
                    <span className="ref text-muted-foreground">À faire</span>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <div className="min-w-48 flex-1">
                    <label className="text-xs font-medium text-muted-foreground">
                      Date du rendez-vous
                    </label>
                    <Input
                      type="date"
                      value={d.rdvPris ? (d.rdvDate ?? "") : rdvDate}
                      onChange={(e) =>
                        d.rdvPris
                          ? setJalon(d.id, "rdv", true, { date: e.target.value })
                          : setRdvDate(e.target.value)
                      }
                    />
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Notes libres de l'équipe */}
        {voir("notes") && (
          <Card className="panel" style={{ order: rang("notes") }}>
            <CardHeader>
              <CardTitle className="text-lg">Notes de l'équipe</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Ce que l'agent veut transmettre au suivant : un appel passé, une pièce promise, une
                consigne du client. Signées et horodatées automatiquement.
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <textarea
                  value={noteTexte}
                  onChange={(e) => setNoteTexte(e.target.value)}
                  rows={3}
                  maxLength={2000}
                  placeholder="Ex. Client rappelé le 30/09, apporte ses fiches de paie lundi."
                  className="w-full resize-y rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">{noteTexte.length}/2000</span>
                  <Button
                    size="sm"
                    disabled={!noteTexte.trim() || noteEnCours}
                    onClick={async () => {
                      setNoteEnCours(true);
                      try {
                        await ajouterNote(d.id, noteTexte.trim());
                        setNoteTexte("");
                      } finally {
                        setNoteEnCours(false);
                      }
                    }}
                  >
                    {noteEnCours ? "Ajout…" : "Ajouter la note"}
                  </Button>
                </div>
              </div>

              {d.notesAgent.length === 0 ? (
                <p className="text-sm text-muted-foreground">Aucune note pour l'instant.</p>
              ) : (
                <ul className="space-y-2">
                  {d.notesAgent.map((n, i) => (
                    <li
                      key={`${n.date}-${i}`}
                      className="rounded-xl border border-border bg-muted/30 px-4 py-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <span className="ref text-muted-foreground">
                          {n.auteur} · {n.date}
                        </span>
                        <button
                          onClick={() => supprimerNote(d.id, i)}
                          className="text-muted-foreground hover:text-[var(--stop)]"
                          aria-label="Supprimer cette note"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p className="mt-1 whitespace-pre-line text-sm text-foreground">{n.texte}</p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        )}

        {/* Informations saisies à l'ouverture du dossier */}
        <Card className="panel" style={{ order: rang("client") }}>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle className="text-lg">Informations du client</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Saisies à l'ouverture du dossier, modifiables à tout moment.
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={openEdit}>
              <Pencil className="h-3.5 w-3.5" /> Modifier
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Identité
              </div>
              <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
                <Ligne label="Nom du client" valeur={d.client.nom} />
                <Ligne label="Date de naissance" valeur={d.client.naissance} />
                <Ligne label="Téléphone" valeur={d.client.telephone} />
                <Ligne label="Ville" valeur={d.client.ville} />
                <Ligne
                  label="Origine"
                  valeur={
                    d.profile.origine === "site"
                      ? "Vient du site (landing)"
                      : d.profile.origine === "direct"
                        ? "Directement chez nous"
                        : "Non renseignée"
                  }
                />
              </dl>
            </div>
            <div>
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Séjour envisagé
              </div>
              <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
                <Ligne
                  label="Départ souhaité"
                  valeur={
                    d.client.voyageDebut
                      ? new Date(d.client.voyageDebut).toLocaleDateString("fr-FR")
                      : null
                  }
                />
                <Ligne
                  label="Retour souhaité"
                  valeur={
                    d.client.voyageFin
                      ? new Date(d.client.voyageFin).toLocaleDateString("fr-FR")
                      : null
                  }
                />
                {d.client.voyageDebut && d.client.voyageFin && (
                  <Ligne
                    label="Durée"
                    valeur={`${moisEntre(d.client.voyageDebut, d.client.voyageFin)} mois (${joursEntre(
                      d.client.voyageDebut,
                      d.client.voyageFin,
                    )} jours)`}
                  />
                )}
              </dl>
            </div>
            <div>
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Dossier
              </div>
              <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
                <Ligne label="Type de visa" valeur={d.titre} />
                <Ligne label="Catégorie" valeur={d.categorie} />
                <Ligne label="Centre de dépôt" valeur={d.centre} />
                <Ligne
                  label="Modalité de paiement"
                  valeur={
                    d.modalitePaiement === "libre" && d.acompteManuel !== null
                      ? `${MODALITE_LABEL.libre} · acompte ${mad(d.acompteManuel)}`
                      : MODALITE_LABEL[d.modalitePaiement]
                  }
                />
              </dl>
            </div>

            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Passeport
                </span>
                {statutPasseport === "ok" && (
                  <span className="ref text-[var(--ok)]">Validité conforme</span>
                )}
                {PASSEPORT_LABEL[statutPasseport] && (
                  <span className="ref text-[var(--stop)]">{PASSEPORT_LABEL[statutPasseport]}</span>
                )}
              </div>
              {d.client.passeportNumero ? (
                <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
                  <Ligne label="Numéro" valeur={d.client.passeportNumero} />
                  <Ligne label="Lieu de délivrance" valeur={d.client.passeportLieu} />
                  <Ligne
                    label="Délivré le"
                    valeur={
                      d.client.passeportDelivrance
                        ? new Date(d.client.passeportDelivrance).toLocaleDateString("fr-FR")
                        : null
                    }
                  />
                  <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border/60 pb-1.5">
                    <dt className="text-xs text-muted-foreground">Expire le</dt>
                    <dd
                      className={cn(
                        "text-sm font-medium",
                        PASSEPORT_LABEL[statutPasseport] ? "text-[var(--stop)]" : "text-foreground",
                      )}
                    >
                      {d.client.passeportExpiration
                        ? new Date(d.client.passeportExpiration).toLocaleDateString("fr-FR")
                        : "-"}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Passeport non renseigné - cliquez sur « Modifier » pour saisir le numéro et les
                  dates.
                </p>
              )}
              {PASSEPORT_LABEL[statutPasseport] && minimumPasseport && (
                <p className="mt-2 text-xs text-[var(--stop)]">
                  Validité requise jusqu'au {new Date(minimumPasseport).toLocaleDateString("fr-FR")}{" "}
                  (retour + 3 mois).
                </p>
              )}
            </div>

            {/* Réponses libres du questionnaire, regroupées par sujet. */}
            {detailsGroupes.map((g) => (
              <div key={g.titre}>
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {g.titre}
                </div>
                <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
                  {g.lignes.map((l) => (
                    <Ligne key={l.label} label={l.label} valeur={l.valeur} />
                  ))}
                </dl>
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Réponses de la qualification pour CE client */}
        {voir("qualif") && d.qualification.length > 0 && (
          <Card className="panel" style={{ order: rang("qualif") }}>
            <CardHeader className="flex flex-row items-start justify-between gap-3">
              <div>
                <CardTitle className="text-lg">
                  Questions posées au client ({d.qualification.length})
                </CardTitle>
                <p className="mt-1 text-xs text-muted-foreground">
                  Le fil exact de la Boussole au moment de l'ouverture du dossier - figé, même si
                  l'arbre de qualification évolue ensuite. Si une réponse a été mal saisie,
                  corrigez-la : chaque correction est journalisée.
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="shrink-0"
                onClick={() => {
                  setFilEnEdition(d.qualification.map((q) => ({ ...q })));
                  setFilErreur(null);
                  setFilOuvert(true);
                }}
              >
                <Pencil className="h-3.5 w-3.5" /> Corriger les réponses
              </Button>
            </CardHeader>
            <CardContent className="space-y-2">
              {d.qualification.map((qr, i) => (
                <div
                  key={i}
                  className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border bg-muted/30 px-4 py-2.5"
                >
                  <span className="min-w-0 flex-1 text-sm text-muted-foreground">
                    {qr.question}
                  </span>
                  <span className="shrink-0 rounded-full bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground">
                    {qr.reponse}
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {(voir("pieces") || voir("paiements")) && (
          <div
            className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3"
            style={{ order: Math.min(rang("pieces"), rang("paiements")) }}
          >
            {voir("pieces") && (
              <Card className={cn("panel", voir("paiements") ? "lg:col-span-2" : "lg:col-span-3")}>
                <CardHeader className="flex flex-row items-center justify-between">
                  <CardTitle className="text-lg">
                    Checklist des pièces ({c.ok}/{c.total})
                  </CardTitle>
                  <div className="h-2 w-32 overflow-hidden rounded-full bg-muted">
                    <div className="h-full bg-primary" style={{ width: `${c.pct}%` }} />
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Pièces officielles France-Visas
                    </div>
                    <ul className="space-y-2">
                      {d.pieces
                        .map((p, i) => ({ p, i }))
                        .filter(({ p }) => p.source === "officiel")
                        .map(({ p, i }) => (
                          <li key={i} className="flex items-start gap-2.5">
                            <Checkbox
                              checked={p.fourni}
                              disabled={cloture}
                              onCheckedChange={() => togglePiece(d.id, i)}
                              className="mt-0.5"
                            />
                            <span
                              className={cn(
                                "text-sm",
                                p.fourni ? "text-foreground" : "text-foreground/90",
                              )}
                            >
                              {p.label}
                            </span>
                          </li>
                        ))}
                      {d.pieces.filter((p) => p.source === "officiel").length === 0 && (
                        <li className="text-sm text-muted-foreground">
                          Aucune pièce officielle listée pour ce cas - voir les notes du dossier.
                        </li>
                      )}
                    </ul>
                  </div>
                  {d.pieces.some((p) => p.source === "eiden") && (
                    <div>
                      <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Recommandations Eiden (non exigées)
                      </div>
                      <ul className="space-y-2">
                        {d.pieces
                          .map((p, i) => ({ p, i }))
                          .filter(({ p }) => p.source === "eiden")
                          .map(({ p, i }) => (
                            <li key={i} className="flex items-start gap-2.5">
                              <Checkbox
                                checked={p.fourni}
                                disabled={cloture}
                                onCheckedChange={() => togglePiece(d.id, i)}
                                className="mt-0.5"
                              />
                              <span className="text-sm text-muted-foreground">{p.label}</span>
                            </li>
                          ))}
                      </ul>
                    </div>
                  )}
                  {notesAffichees.length > 0 && (
                    <div className="border-l-2 border-[var(--info)] pl-3">
                      <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--info)]">
                        Notes
                      </div>
                      <ul className="space-y-1">
                        {notesAffichees.map((n, i) => (
                          <li key={i} className="whitespace-pre-line text-xs text-foreground/80">
                            {n}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {voir("paiements") && (
              <div className={cn("flex flex-col gap-6", !voir("pieces") && "lg:col-span-3")}>
                {/* Pack & paiements */}
                <Card className="panel">
                  <CardHeader>
                    <CardTitle className="text-lg">Pack & paiements</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="text-sm font-medium text-foreground">
                      {formuleLabel(d.pack)}
                    </div>
                    <ChoixFormule
                      value={
                        formuleBrouillon ?? {
                          pack: d.pack,
                          services: d.services,
                          prixManuel: d.prixManuel,
                        }
                      }
                      disabled={cloture}
                      onChange={(f) => {
                        setFormuleErreur(null);
                        setFormuleBrouillon(f);
                      }}
                    />
                    {formuleBrouillon && (
                      <div className="space-y-2">
                        {formuleErreur && (
                          <p className="text-xs text-destructive">{formuleErreur}</p>
                        )}
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            disabled={
                              (formuleBrouillon.pack === "carte" &&
                                erreurServices(formuleBrouillon.services) !== null) ||
                              erreurPrixManuel(formuleBrouillon.prixManuel) !== null
                            }
                            onClick={async () => {
                              try {
                                await changerPack(
                                  d.id,
                                  formuleBrouillon.pack,
                                  formuleBrouillon.services,
                                  formuleBrouillon.prixManuel,
                                );
                                setFormuleBrouillon(null);
                              } catch (err) {
                                setFormuleErreur(err instanceof Error ? err.message : String(err));
                              }
                            }}
                          >
                            Appliquer
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setFormuleBrouillon(null);
                              setFormuleErreur(null);
                            }}
                          >
                            Annuler
                          </Button>
                        </div>
                      </div>
                    )}

                    <div className="border-t border-border pt-3">
                      <label className="text-xs font-medium text-muted-foreground">
                        Modalité de paiement
                      </label>
                      <ChoixModalite
                        value={
                          modaliteBrouillon ?? {
                            modalite: d.modalitePaiement,
                            acompteManuel: d.acompteManuel,
                          }
                        }
                        prix={prixFormule(d.pack, d.services, d.prixManuel)}
                        disabled={cloture}
                        onChange={async (v) => {
                          setModaliteErreur(null);
                          // Acompte libre : on attend le montant puis « Appliquer ».
                          if (v.modalite === "libre") {
                            setModaliteBrouillon(v);
                            return;
                          }
                          setModaliteBrouillon(null);
                          try {
                            await changerModalite(d.id, v.modalite);
                          } catch (err) {
                            setModaliteErreur(err instanceof Error ? err.message : String(err));
                          }
                        }}
                      />
                      {modaliteErreur && (
                        <p className="mt-1 text-xs text-destructive">{modaliteErreur}</p>
                      )}
                      {modaliteBrouillon && (
                        <div className="mt-2 flex gap-2">
                          <Button
                            size="sm"
                            disabled={
                              erreurAcompteManuel(
                                modaliteBrouillon.modalite,
                                modaliteBrouillon.acompteManuel,
                                prixFormule(d.pack, d.services, d.prixManuel),
                              ) !== null
                            }
                            onClick={async () => {
                              try {
                                await changerModalite(
                                  d.id,
                                  modaliteBrouillon.modalite,
                                  modaliteBrouillon.acompteManuel,
                                );
                                setModaliteBrouillon(null);
                              } catch (err) {
                                setModaliteErreur(err instanceof Error ? err.message : String(err));
                              }
                            }}
                          >
                            Appliquer
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setModaliteBrouillon(null);
                              setModaliteErreur(null);
                            }}
                          >
                            Annuler
                          </Button>
                        </div>
                      )}
                    </div>

                    <div className="space-y-2 border-t border-border pt-3">
                      {d.paiements.map((p, i) => (
                        <div key={i} className="flex items-center justify-between text-sm">
                          <div>
                            <div className="text-foreground">{p.libelle}</div>
                            <div className="text-xs text-muted-foreground">
                              {p.date ?? "En attente"} · {ECHEANCE_LABEL[p.echeance ?? "solde"]}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="ref text-foreground">{p.montant} MAD</span>
                            {p.encaisse ? (
                              <span className="rounded-full bg-[var(--ok-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--ok)]">
                                Encaissé
                              </span>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={cloture}
                                onClick={() => encaisser(d.id, i)}
                              >
                                Encaisser
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                      {d.paiements.length === 0 && (
                        <p className="text-sm text-muted-foreground">Aucun paiement enregistré.</p>
                      )}
                    </div>
                    <div className="flex items-center justify-between border-t border-border pt-3 text-sm font-medium">
                      <span className="text-muted-foreground">Total encaissé</span>
                      <span className="text-foreground">
                        {totalEncaisse} / {totalDu} MAD
                      </span>
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}
          </div>
        )}

        {/* Dépôt et pièces jointes : sous la checklist, pas dans une colonne étroite. */}
        {(voir("centre") || voir("documents")) && (
          <div
            className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3"
            style={{ order: Math.min(rang("centre"), rang("documents")) }}
          >
            {voir("centre") && (
              <Card
                className={cn("panel", !voir("documents") && "lg:col-span-3")}
                style={{ order: rang("centre") }}
              >
                <CardHeader>
                  <CardTitle className="text-lg">Centre de dépôt</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Pays visé</span>
                    <span className="font-medium text-foreground">
                      {d.centre.includes("BLS") ? "Espagne" : "France"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="shrink-0 text-muted-foreground">Centre</span>
                    <Select
                      value={d.centre}
                      disabled={cloture}
                      onValueChange={(v) => changerCentre(d.id, v as Centre)}
                    >
                      <SelectTrigger className="h-8 w-auto text-sm font-medium">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {CENTRES.map((c) => (
                          <SelectItem key={c} value={c}>
                            {c}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Le client dépose lui-même son dossier au centre - Eiden ne prend pas le
                    rendez-vous.
                  </p>
                </CardContent>
              </Card>
            )}

            {voir("documents") && (
              <Card
                className={cn("panel", voir("centre") ? "lg:col-span-2" : "lg:col-span-3")}
                style={{ order: rang("documents") }}
              >
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                  <CardTitle className="text-lg">Documents</CardTitle>
                  <div className="flex items-center gap-2">
                    <AutorisationBadge autorise={d.uploadAutorise} />
                    {(me?.role === "ceo" || me?.role === "reception") && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setUploadAutorisation(d.id, !d.uploadAutorise)}
                      >
                        {d.uploadAutorise ? "Bloquer" : "Autoriser"}
                      </Button>
                    )}
                  </div>
                </CardHeader>
                <CardContent>
                  <DocumentsPanel dossierId={d.id} authorized={d.uploadAutorise} />
                </CardContent>
              </Card>
            )}
          </div>
        )}
      </div>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Modifier les informations du client</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="text-xs font-medium text-muted-foreground">Origine du client</label>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Origine">
                {(
                  [
                    { v: "site", l: "Vient du site" },
                    { v: "direct", l: "Directement chez nous" },
                  ] as const
                ).map((o) => (
                  <button
                    key={o.v}
                    type="button"
                    role="radio"
                    aria-checked={editOrigine === o.v}
                    onClick={() => setEditOrigine(o.v)}
                    className={cn(
                      "rounded-xl border px-3 py-2 text-left text-sm font-medium transition-colors hover:border-primary hover:bg-accent",
                      editOrigine === o.v ? "border-primary bg-accent" : "border-border",
                    )}
                  >
                    {o.l}
                  </button>
                ))}
              </div>
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs font-medium text-muted-foreground">Nom du client</label>
              <Input
                value={editNom}
                onChange={(e) => setEditNom(e.target.value)}
                placeholder="Nom complet"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Téléphone</label>
              <Input
                value={editTelephone}
                onChange={(e) => setEditTelephone(e.target.value)}
                placeholder="06 00 00 00 00"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Ville</label>
              <Input
                value={editVille}
                onChange={(e) => setEditVille(e.target.value)}
                placeholder="Agadir"
              />
            </div>
            <div className="col-span-2">
              <label className="text-xs font-medium text-muted-foreground">Date de naissance</label>
              <Input
                value={editNaissance}
                onChange={(e) => setEditNaissance(e.target.value)}
                placeholder="JJ/MM/AAAA"
              />
            </div>
            <div className="col-span-2 mt-1 border-t border-border pt-3">
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Séjour envisagé
              </div>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Départ souhaité</label>
              <Input
                type="date"
                value={editVoyageDebut}
                onChange={(e) => setEditVoyageDebut(e.target.value)}
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Retour souhaité</label>
              <Input
                type="date"
                value={editVoyageFin}
                min={editVoyageDebut || undefined}
                onChange={(e) => setEditVoyageFin(e.target.value)}
              />
            </div>
            <div className="col-span-2 mt-1 border-t border-border pt-3">
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Passeport
              </div>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Numéro</label>
              <Input
                value={editPassNumero}
                onChange={(e) => setEditPassNumero(e.target.value)}
                placeholder="AB1234567"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">
                Lieu de délivrance
              </label>
              <Input
                value={editPassLieu}
                onChange={(e) => setEditPassLieu(e.target.value)}
                placeholder="Agadir"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Délivré le</label>
              <Input
                type="date"
                value={editPassDelivrance}
                onChange={(e) => {
                  setEditPassDelivrance(e.target.value);
                  // Passeport marocain : 5 ans, proposé si l'expiration est encore vide.
                  if (!editPassExpiration) {
                    const suggestion = expirationParDefaut(e.target.value);
                    if (suggestion) setEditPassExpiration(suggestion);
                  }
                }}
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Expire le</label>
              <Input
                type="date"
                value={editPassExpiration}
                onChange={(e) => setEditPassExpiration(e.target.value)}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                5 ans après la délivrance par défaut - modifiable.
              </p>
            </div>
            <div className="col-span-2 mt-1 border-t border-border pt-3">
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Dossier
              </div>
            </div>
            <div className="col-span-2 rounded-md border border-border bg-muted/40 px-3 py-2">
              <div className="text-xs text-muted-foreground">Type de visa · Catégorie</div>
              <div className="text-sm font-medium text-foreground">{d.titre}</div>
              <div className="text-xs text-muted-foreground">{d.categorie}</div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                Déterminés par la qualification : ils pilotent la liste de pièces, donc pas
                modifiables à la main.{" "}
                <Link
                  to="/qualification"
                  search={{ dossier: d.id }}
                  className="font-medium text-primary underline"
                >
                  Refaire la qualification
                </Link>{" "}
                pour changer de type.
              </p>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Centre de dépôt</label>
              <Select
                value={editCentre}
                disabled={cloture}
                onValueChange={(v) => setEditCentre(v as Centre)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CENTRES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">
                Modalité de paiement
              </label>
              <ChoixModalite
                value={{ modalite: editModalite, acompteManuel: editAcompte }}
                prix={prixFormule(d.pack, d.services, d.prixManuel)}
                disabled={
                  cloture ||
                  !(me?.role === "ceo" || me?.role === "reception" || me?.role === "back_office")
                }
                onChange={(v) => {
                  setEditModalite(v.modalite);
                  setEditAcompte(v.acompteManuel);
                }}
              />
            </div>
            {groupesEditables(d.profile.details).map((g) => (
              <div key={g.titre} className="col-span-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="col-span-2 mt-1 border-t border-border pt-3">
                  <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {g.titre}
                  </div>
                </div>
                {g.champs.map((c) => (
                  <div key={c.cle}>
                    <label className="text-xs font-medium text-muted-foreground">{c.label}</label>
                    <Input
                      type={c.type === "date" ? "date" : "text"}
                      value={editDetails[c.cle] ?? ""}
                      onChange={(e) => setEditDetails((v) => ({ ...v, [c.cle]: e.target.value }))}
                    />
                  </div>
                ))}
              </div>
            ))}
          </div>
          {editErreur && <p className="text-sm text-[var(--stop)]">{editErreur}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOpen(false)}>
              Annuler
            </Button>
            <Button
              disabled={!editNom.trim() || !editTelephone.trim() || !editVille.trim()}
              onClick={saveEdit}
            >
              Enregistrer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Correction des réponses données aux questions de la qualification. */}
      <Dialog open={filOuvert} onOpenChange={(v) => setFilOuvert(v)}>
        <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Corriger les réponses de la qualification</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Pour chaque question posée au client, choisissez la réponse réellement donnée. Les
            questions à saisie libre (nom d'hôtel, dates) restent modifiables au clavier. Chaque
            correction est journalisée.
          </p>
          <div className="space-y-4">
            {filEnEdition.map((qr, i) => {
              const options = reponsesPossibles(qr);
              return (
                <div key={i} className="space-y-2 rounded-xl border border-border p-3">
                  <div className="text-sm font-medium text-foreground">{qr.question}</div>
                  {options ? (
                    <div className="space-y-1">
                      <label
                        htmlFor={`fil-reponse-${i}`}
                        className="text-xs font-medium text-muted-foreground"
                      >
                        Réponse donnée
                      </label>
                      <Select
                        value={qr.reponse || REPONSE_VIDE}
                        onValueChange={(v) =>
                          setFilEnEdition((f) =>
                            f.map((x, j) =>
                              j === i ? { ...x, reponse: v === REPONSE_VIDE ? "" : v } : x,
                            ),
                          )
                        }
                      >
                        <SelectTrigger id={`fil-reponse-${i}`}>
                          <SelectValue placeholder="Choisir la réponse" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={REPONSE_VIDE}>À répondre</SelectItem>
                          {options.map((o) => (
                            <SelectItem key={o} value={o}>
                              {o}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {!qr.reponse && (
                        <p className="text-xs text-muted-foreground">
                          Question ajoutée par la correction : à confirmer avec le client.
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <label
                        htmlFor={`fil-reponse-${i}`}
                        className="text-xs font-medium text-muted-foreground"
                      >
                        Réponse
                      </label>
                      <Input
                        id={`fil-reponse-${i}`}
                        value={qr.reponse}
                        maxLength={2000}
                        onChange={(e) =>
                          setFilEnEdition((f) =>
                            f.map((x, j) => (j === i ? { ...x, reponse: e.target.value } : x)),
                          )
                        }
                      />
                    </div>
                  )}
                </div>
              );
            })}
            {filEnEdition.length === 0 && (
              <p className="text-sm text-muted-foreground">Aucune question à corriger.</p>
            )}
            {filErreur && <p className="text-sm text-destructive">{filErreur}</p>}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setFilOuvert(false)}>
              Annuler
            </Button>
            <Button
              disabled={filEnCours}
              onClick={async () => {
                if (filEnEdition.some((q) => !q.question.trim())) {
                  setFilErreur("Chaque question doit rester renseignée.");
                  return;
                }
                setFilErreur(null);
                setFilEnCours(true);
                try {
                  await updateQualification(d.id, filEnEdition);
                  setFilOuvert(false);
                } catch (err) {
                  setFilErreur(err instanceof Error ? err.message : String(err));
                } finally {
                  setFilEnCours(false);
                }
              }}
            >
              {filEnCours ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={refusOpen} onOpenChange={setRefusOpen}>
        {" "}
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Enregistrer un refus de visa</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Le motif communiqué par le consulat conditionne toute nouvelle tentative : sans lui,
              impossible de savoir quoi corriger pour le prochain dossier.
            </p>
            <div>
              <label className="text-xs font-medium text-muted-foreground">
                Motif du refus (tel que communiqué)
              </label>
              <Input
                value={refusMotif}
                onChange={(e) => setRefusMotif(e.target.value)}
                placeholder="Ex. justificatifs de ressources insuffisants"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRefusOpen(false)}>
              Annuler
            </Button>
            <Button
              className="bg-[var(--stop)] text-white hover:bg-[var(--stop)]/90"
              onClick={async () => {
                await setDecision(d.id, "refuse", refusMotif.trim() || undefined);
                setRefusOpen(false);
              }}
            >
              Enregistrer le refus
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer ce dossier ?</AlertDialogTitle>
            <AlertDialogDescription>
              Le dossier <b>{d.id}</b> de <b>{d.client.nom}</b> sera définitivement supprimé, avec
              ses pièces et paiements. Cette action est irréversible.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Annuler</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                confirmDelete();
              }}
              className="bg-[var(--stop)] text-white hover:bg-[var(--stop)]/90"
            >
              {deleting ? "Suppression…" : "Supprimer définitivement"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
