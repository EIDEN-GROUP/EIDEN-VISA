import { useEffect, useState } from "react";
import useEmblaCarousel from "embla-carousel-react";
import { cn } from "@/lib/utils";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  TREE,
  PERSONNE_FIN,
  PERSONNE_QUI,
  getFixedCase,
  buildCourtSejour,
  buildLongSejour,
  type Profile,
  type CaseResult,
} from "@/lib/visa-rules";
import {
  piecesFromCase,
  planPaiement,
  erreurServices,
  erreurPrixManuel,
  erreurAcompteManuel,
  prixFormule,
  CENTRES,
  CASE_PROVISOIRE,
  TITRE_PROVISOIRE,
  CATEGORIE_PROVISOIRE,
  type Dossier,
  type Centre,
  type Modalite,
} from "@/lib/dossier-model";
import { ChoixFormule, type Formule } from "@/components/dossier/choix-formule";
import { ChoixModalite } from "@/components/dossier/choix-modalite";
import {
  useDossiers,
  useCurrentUser,
  useDossier,
  useApplyQualification,
  ROLE_LABEL,
} from "@/lib/store";
import {
  joursEntre,
  moisEntre,
  expirationParDefaut,
  moisDepuis,
  joursDepuis,
  SEUIL_VISA_MOIS,
} from "@/lib/date-calc";
import { NiveauBadge } from "@/components/dossier/badges";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ArrowLeft, Check, RotateCcw, ChevronLeft, ChevronRight } from "lucide-react";
import stampApproved from "@/assets/decorations/stamp-visa-approved.png";
import stampName from "@/assets/decorations/stamp-name.png";
import stampFamily from "@/assets/decorations/stamp-family.png";
import stampChild from "@/assets/decorations/stamp-child.png";

/** Dossier provisoire (créé avant la qualification) : cas et libellés « à qualifier ». */
export const Route = createFileRoute("/_app/qualification")({
  component: Qualification,
  validateSearch: (s: Record<string, unknown>) => ({
    dossier: typeof s["dossier"] === "string" ? s["dossier"] : undefined,
  }),
});

/**
 * Reprise d'un dossier existant (fiche → « Reprendre la qualification ») : le
 * dossier est chargé ici, puis l'éditeur est monté avec ses valeurs déjà
 * pré-remplies (la clé force le remontage quand le dossier arrive).
 */
function Qualification() {
  const recherche = Route.useSearch();
  const repriseId = recherche["dossier"] ?? "";
  const { dossier } = useDossier(repriseId, Boolean(repriseId));
  return <QualificationForm key={dossier?.id ?? "nouveau"} dossierRepris={dossier ?? undefined} />;
}

/** Une réponse donnée. `avant` = profil avant cette réponse (pour le restaurer au retour),
 *  `idx` = options choisies du nœud, `champs` = saisies d'un nœud à champs : de quoi
 *  retrouver la réponse en revenant en arrière. */
type Step = {
  nodeKey: string;
  label: string;
  avant: Profile;
  idx?: number[];
  champs?: Record<string, string>;
};

const FAMILY_BASES: Profile["base"][] = [
  "visite_generale",
  "visite_enfant_parent",
  "famille_ue",
  "visite_familiale_membre",
  "enfant_parent_francais",
];
const FAMILY_CASE_KEYS = [
  "t3",
  "t4",
  "t5",
  "b_famille",
  "b_enfant_parent",
  "b_ue_famille",
  "b_long",
  "conjoint_court",
  "d_refugie",
  "d_subsidiaire",
  "d_apatride",
];

function familyRelated(caseKey: string, profile: Profile) {
  return FAMILY_CASE_KEYS.includes(caseKey) || FAMILY_BASES.includes(profile.base);
}

/**
 * Écart entre deux dates saisies par l'agent. La date du jour est un champ du
 * formulaire, pas l'horloge du poste : c'est l'agent qui la renseigne.
 */
function Calcul59Mois({
  obtention,
  reference,
}: {
  obtention: string | undefined;
  reference: string | undefined;
}) {
  if (!obtention || !reference) return null;
  const ref = new Date(reference);
  if (Number.isNaN(ref.getTime())) return null;
  const mois = moisDepuis(obtention, ref);
  const jours = joursDepuis(obtention, ref);
  if (mois === null || jours === null) return null;

  return (
    <div className="mt-2 rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs sm:col-span-2">
      {jours < 0 ? (
        <div className="font-medium text-[var(--stop)]">
          La date d'obtention est postérieure à la date du jour - à corriger.
        </div>
      ) : (
        <div className="font-medium text-foreground">
          Écart : {mois} mois · {jours} jours{" "}
          <span className="font-normal text-muted-foreground">
            ({mois >= SEUIL_VISA_MOIS ? "≥" : "<"} {SEUIL_VISA_MOIS} mois)
          </span>
        </div>
      )}
    </div>
  );
}

function QualificationForm({ dossierRepris }: { dossierRepris?: Dossier | undefined }) {
  const navigate = useNavigate();
  const { ajouter } = useDossiers();
  const { user: currentUser } = useCurrentUser();
  const { appliquer } = useApplyQualification();
  /**
   * Trois phases : on crée d'abord le dossier (le client est en face), puis on
   * qualifie, puis on applique la qualification au dossier. Avant, les questions
   * venaient d'abord et le dossier n'existait qu'ensuite.
   */
  const [phase, setPhase] = useState<"identite" | "questions" | "resultat">(
    dossierRepris ? "questions" : "identite",
  );
  const [dossierId, setDossierId] = useState<string | null>(dossierRepris?.id ?? null);
  const [enregistrementEnCours, setEnregistrementEnCours] = useState(false);

  const [nodeKey, setNodeKey] = useState("start");
  const [profile, setProfile] = useState<Profile>({});
  const [history, setHistory] = useState<Step[]>([]);
  const [result, setResult] = useState<{ caseKey: string; c: CaseResult } | null>(null);
  /** Cas atteint en fin de branche, mis de côté le temps de poser les questions
   *  d'hébergeant (dernier bloc du questionnaire). `enCours` = bloc en cours de saisie ;
   *  `false` = cas déjà résolu, la clé est gardée pour que « Revenir sur la dernière
   *  question » redonne le même résultat. */
  const [cas, setCas] = useState<{ key: string; enCours: boolean } | null>(null);
  const [origine, setOrigine] = useState<"site" | "direct" | null>(
    dossierRepris?.profile.origine ?? null,
  );
  const [nom, setNom] = useState(dossierRepris?.client.nom ?? "");
  const [telephone, setTelephone] = useState(dossierRepris?.client.telephone ?? "");
  const [ville, setVille] = useState(dossierRepris?.client.ville ?? "");
  const [naissance, setNaissance] = useState(dossierRepris?.client.naissance ?? "");
  const [voyageDebut, setVoyageDebut] = useState(dossierRepris?.client.voyageDebut ?? "");
  const [voyageFin, setVoyageFin] = useState(dossierRepris?.client.voyageFin ?? "");
  const [passNumero, setPassNumero] = useState(dossierRepris?.client.passeportNumero ?? "");
  const [passDelivrance, setPassDelivrance] = useState(
    dossierRepris?.client.passeportDelivrance ?? "",
  );
  const [passExpiration, setPassExpiration] = useState(
    dossierRepris?.client.passeportExpiration ?? "",
  );
  const [passLieu, setPassLieu] = useState(dossierRepris?.client.passeportLieu ?? "");
  const [centre, setCentre] = useState<Centre>(dossierRepris?.centre ?? CENTRES[0]);
  const [modalite, setModalite] = useState<Modalite>(dossierRepris?.modalitePaiement ?? "comptant");
  // Acompte libre : montant réellement versé par le client (`NaN` = champ vide).
  const [acompteManuel, setAcompteManuel] = useState<number | null>(
    dossierRepris?.acompteManuel ?? null,
  );
  // Pack (Essentiel par défaut) ou services à l'unité.
  const [formule, setFormule] = useState<Formule>({
    pack: dossierRepris?.pack ?? "base",
    services: dossierRepris?.services ?? [],
    prixManuel: dossierRepris?.prixManuel ?? null,
  });

  // Nombre de jours du séjour envisagé - jour de fin exclu (méthode calculconversion.com
  // validée par l'équipe : 21→25 mars = 4 jours, pas 5). `null` tant que les deux dates ne
  // sont pas renseignées.
  const dureeSejour = voyageDebut && voyageFin ? joursEntre(voyageDebut, voyageFin) : null;

  const node = TREE[nodeKey]!;
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});

  // Carrousel : une question par diapo. On peut revenir en arrière pour relire ses
  // réponses, mais jamais dépasser la question en cours - elle est toujours la dernière.
  const [emblaRef, emblaApi] = useEmblaCarousel({ align: "start", duration: 18 });
  const [diapo, setDiapo] = useState(0);
  const [peutReculer, setPeutReculer] = useState(false);
  const [peutAvancer, setPeutAvancer] = useState(false);
  const [histoOuverte, setHistoOuverte] = useState(true);
  /** Options cochées d'un nœud à choix multiples (indices dans `node.opts`). */
  const [multiPick, setMultiPick] = useState<{ nodeKey: string; sel: number[] }>({
    nodeKey: "",
    sel: [],
  });

  // Reprise d'un dossier existant : les valeurs sont déjà reprises à l'initialisation
  // (le composant est remonté quand le dossier arrive), rien à synchroniser ici.
  // La sélection appartient à un nœud : changer de question la remet à zéro sans effet.
  const multiSel = multiPick.nodeKey === nodeKey ? multiPick.sel : [];

  useEffect(() => {
    if (!emblaApi) return;
    const onSelect = () => {
      setDiapo(emblaApi.selectedScrollSnap());
      setPeutReculer(emblaApi.canScrollPrev());
      setPeutAvancer(emblaApi.canScrollNext());
    };
    emblaApi.on("select", onSelect);
    emblaApi.on("reInit", onSelect);
    onSelect();
    return () => {
      emblaApi.off("select", onSelect);
      emblaApi.off("reInit", onSelect);
    };
  }, [emblaApi]);

  // Une question répondue ajoute une diapo : on recale la vue sur la question en cours.
  useEffect(() => {
    if (!emblaApi) return;
    emblaApi.reInit();
    emblaApi.scrollTo(history.length);
  }, [emblaApi, history.length, nodeKey]);

  /**
   * Unique point d'arrivée vers un résultat : `opt.r` (choix) ou `node.fieldsResult`
   * (saisie) y aboutissent tous les deux.
   *
   * C'est ici qu'est posé le bloc « personne hébergeante » EN DERNIER. Quand la branche
   * se termine chez un particulier, le résultat n'est pas affiché tout de suite : on met
   * le cas en attente et on enchaîne sur `PERSONNE_QUI`. `PERSONNE_FIN` referme la boucle.
   * Un seul point à instrumenter plutôt qu'une insertion dans chaque branche terminale :
   * impossible d'oublier un motif, donc impossible de laisser un dossier sans la pièce
   * « attestation d'accueil ».
   */
  function goToResult(key: string, nextProfile: Profile) {
    // Chez un particulier : on ne montre pas encore le résultat, on pose les questions
    // d'hébergeant en dernier. `enCours` empêche la boucle infinie (PERSONNE_FIN rend
    // la main au cas mémorisé, sans se re-déclencher lui-même).
    if (key !== PERSONNE_FIN && nextProfile.hebergement === "personne" && !cas?.enCours) {
      setCas({ key, enCours: true });
      setResult(null);
      setNodeKey(PERSONNE_QUI);
      return;
    }
    const finalKey = key === PERSONNE_FIN ? (cas?.key ?? key) : key;
    const c =
      finalKey === "DYNAMIC"
        ? buildCourtSejour(nextProfile)
        : finalKey === "DYNAMIC_LS"
          ? buildLongSejour(nextProfile)
          : (getFixedCase(finalKey) ?? buildCourtSejour(nextProfile));
    // La clé reste mémorisée après résolution : « Revenir sur la dernière question »
    // puis revalider doit redonner le MÊME cas, pas un repli sur le court séjour.
    setCas({ key: finalKey, enCours: false });
    setResult({ caseKey: finalKey, c });
    // Phase 3 : on montre le cas retenu et sa checklist, puis on l'applique au dossier.
    setPhase("resultat");
  }

  function choose(opt: NonNullable<(typeof node)["opts"]>[number], idx?: number[]) {
    const nextProfile = { ...profile, ...(opt.set ?? {}) };
    setProfile(nextProfile);
    setHistory((h) => [
      ...h,
      {
        nodeKey,
        label: opt.l,
        avant: profile,
        idx: idx ?? [node.opts!.findIndex((o) => o === opt)],
      },
    ]);

    if (opt.r) {
      goToResult(opt.n, nextProfile);
      return;
    }
    setNodeKey(opt.n);
  }

  function toggleMulti(i: number) {
    const opt = node.opts![i]!;
    const sel = multiSel.includes(i)
      ? multiSel.filter((x) => x !== i)
      : opt.excl
        ? [i]
        : [...multiSel.filter((x) => !node.opts![x]!.excl), i];
    setMultiPick({ nodeKey, sel });
  }

  function submitMulti() {
    const picked = [...multiSel].sort((a, b) => a - b).map((i) => node.opts![i]!);
    if (!picked.length) return;
    choose(
      {
        l: picked.map((o) => o.l).join(", "),
        n: picked[0]!.n,
        ...(picked[0]!.r ? { r: true } : {}),
        set: Object.assign({}, ...picked.map((o) => o.set ?? {})),
      },
      [...multiSel].sort((a, b) => a - b),
    );
  }

  function submitFields() {
    if (!node.fields || !node.next) return;
    const nextProfile: Profile = {
      ...profile,
      details: { ...profile.details, ...fieldValues },
    };
    setProfile(nextProfile);
    const label = node.fields
      .map((f) => fieldValues[f.key])
      .filter(Boolean)
      .join(" · ");
    setHistory((h) => [
      ...h,
      { nodeKey, label: label || "Renseigné", avant: profile, champs: fieldValues },
    ]);
    setFieldValues({});

    if (node.fieldsResult) {
      goToResult(node.next, nextProfile);
      return;
    }
    setNodeKey(node.next);
  }

  function reset() {
    setNodeKey("start");
    setProfile({});
    setHistory([]);
    setResult(null);
    setCas(null);
    setFieldValues({});
    setOrigine(null);
    setCentre(CENTRES[0]);
    setModalite("comptant");
    setAcompteManuel(null);
    setFormule({ pack: "base", services: [], prixManuel: null });
    setHistoOuverte(true);
    // Recommencer : on revient à la création du dossier (le dossier déjà créé
    // n'est pas supprimé - il reste en attente de qualification).
    setDossierId(null);
    setPhase("identite");
  }

  function retour() {
    if (history.length === 0) return;
    const prev = history[history.length - 1]!;
    setHistory((h) => h.slice(0, -1));
    setNodeKey(prev.nodeKey);
    // On retrouve la réponse donnée : option cochée, ou champs déjà saisis. Le profil revient
    // à son état d'avant cette réponse, pour qu'une réponse différente ne laisse pas de trace.
    setProfile(prev.avant);
    setMultiPick({ nodeKey: prev.nodeKey, sel: prev.idx ?? [] });
    setFieldValues(prev.champs ?? {});
    setResult(null);
    // Retour à la Boussole : on rouvre la dernière question.
    setPhase("questions");
  }

  const formuleIncomplete =
    (formule.pack === "carte" && erreurServices(formule.services) !== null) ||
    erreurPrixManuel(formule.prixManuel) !== null ||
    erreurAcompteManuel(
      modalite,
      acompteManuel,
      prixFormule(formule.pack, formule.services, formule.prixManuel),
    ) !== null;

  const identiteIncomplete =
    !origine || !nom || (dureeSejour !== null && dureeSejour <= 0) || formuleIncomplete;

  /**
   * Phase 1 - le dossier est créé TOUT DE SUITE, sans la qualification : le client
   * est en face, on l'enregistre. Le dossier est provisoire (`PENDING`) : le type
   * de visa, la checklist et le fil des questions arrivent à la phase 3.
   *
   * `avecQuestions = false` : certains clients ne passent pas par les questions. Le
   * dossier est créé tel quel (provisoire) et on ouvre directement sa fiche, où
   * « Reprendre la qualification » reste disponible.
   */
  async function creerDossier(avecQuestions = true) {
    if (!nom) return;
    const year = new Date().getFullYear();
    // Suffixe aléatoire large (base36, 6 caractères) : le risque de collision avec un ID
    // à 4 chiffres devenait réel dès quelques milliers de dossiers.
    const id = `EV-${year}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    // Attribué à la personne réellement connectée ("Connecté en tant que"), pas un texte
    // figé - sinon le journal d'activité et le champ "agent" du dossier se contredisent.
    const agent = currentUser ? `${ROLE_LABEL[currentUser.role]} · ${currentUser.nom}` : "Accueil";
    const dossier: Dossier = {
      id,
      client: {
        nom,
        telephone,
        ville,
        naissance,
        voyageDebut: voyageDebut || null,
        voyageFin: voyageFin || null,
        passeportNumero: passNumero.trim() || null,
        passeportDelivrance: passDelivrance || null,
        passeportExpiration: passExpiration || null,
        passeportLieu: passLieu.trim() || null,
      },
      agent,
      // Le serveur dérive le VRAI agentUserId de la session (voir createDossier) - cette
      // valeur client n'est là que pour satisfaire le type, elle est ignorée par le backend.
      agentUserId: currentUser?.id ?? null,
      assigneeUserId: null,
      ouvertLe: new Date().toLocaleDateString("fr-FR"),
      // Dossier provisoire : la qualification n'est pas encore faite.
      caseKey: CASE_PROVISOIRE,
      profile: origine ? { ...profile, origine } : profile,
      qualification: [],
      titre: TITRE_PROVISOIRE,
      categorie: CATEGORIE_PROVISOIRE,
      niveau: "attention",
      pack: formule.pack,
      services: formule.services,
      prixManuel: formule.prixManuel,
      modalitePaiement: modalite,
      acompteManuel: modalite === "libre" ? acompteManuel : null,
      etape: 1,
      centre,
      uploadAutorise: false,
      pieces: [],
      // Échéancier dérivé du pack et de la modalité choisis à l'accueil :
      // comptant = une ligne de solde, acompte = 50 % / 15 % / montant libre + solde.
      paiements: planPaiement(
        formule.pack,
        modalite,
        formule.services,
        formule.prixManuel,
        acompteManuel,
      ),
      // Les réponses libres ne sont plus aplaties ici : elles vivent dans `profile.details`,
      // et la fiche dossier les affiche groupées par sujet.
      notes: [],
      decision: "en_attente",
      decisionDate: null,
      decisionMotif: null,
      notesAgent: [],
      recuRemis: false,
      recuLe: null,
      franceVisasFait: false,
      franceVisasRef: null,
      franceVisasLe: null,
      rdvPris: false,
      rdvDate: null,
      rdvLe: null,
    };
    await ajouter(dossier);
    setDossierId(id);
    if (avecQuestions) setPhase("questions");
    else navigate({ to: "/dossiers/$id", params: { id } });
  }

  /**
   * Phase 3 - la qualification (cas, checklist, points de vigilance, fil des
   * questions) est appliquée au dossier, puis on ouvre la fiche.
   */
  async function enregistrerQualification() {
    if (!result || !dossierId) return;
    setEnregistrementEnCours(true);
    try {
      await appliquer({
        id: dossierId,
        caseKey: result.caseKey,
        titre: result.c.title,
        categorie: result.c.cat,
        niveau: result.c.level,
        profile: origine ? { ...profile, origine } : profile,
        pieces: piecesFromCase(result.c),
        notes: result.c.notes,
        // Le fil des questions réellement posées à CE client, figé ici : l'arbre
        // évoluera, la trace du dossier ne doit pas bouger avec lui. Le `nodeKey`
        // permet de reproposer les réponses possibles si l'agent doit corriger
        // une réponse.
        qualification: history.map((h) => ({
          question: TREE[h.nodeKey]?.q ?? h.nodeKey,
          reponse: h.label,
          nodeKey: h.nodeKey,
        })),
      });
      navigate({ to: "/dossiers/$id", params: { id: dossierId } });
    } finally {
      setEnregistrementEnCours(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">Assistant de qualification</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Boussole de qualification Eiden Visa, pas à pas.
          </p>
        </div>
        <div className="flex items-center gap-1">
          {(history.length > 0 || result) && (
            <Button variant="ghost" size="sm" onClick={reset}>
              <RotateCcw className="h-3.5 w-3.5" /> Recommencer
            </Button>
          )}
          {/* Le client ne veut pas aller au bout : le dossier existe déjà, on ouvre sa
              fiche sans qualification (les réponses données ne sont pas enregistrées). */}
          {phase === "questions" && dossierId && (
            <Button
              variant="outline"
              size="sm"
              title="Le dossier reste à qualifier ; les réponses déjà données ne sont pas enregistrées."
              onClick={() => navigate({ to: "/dossiers/$id", params: { id: dossierId } })}
            >
              Passer les questions
            </Button>
          )}
        </div>
      </div>

      {/* Réponses données : toujours en haut, ouvertes par défaut, pour que l'agent voie
          d'un coup d'œil ce qui a été répondu - pendant les questions comme sur le résultat. */}
      {history.length > 0 && (
        <div className="rounded-xl border border-border bg-muted/30">
          <button
            onClick={() => setHistoOuverte((o) => !o)}
            className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left"
          >
            <span className="text-sm font-medium text-foreground">
              {history.length} réponse{history.length > 1 ? "s" : ""} donnée
              {history.length > 1 ? "s" : ""}
            </span>
            <span className="flex items-center gap-1 text-xs text-primary">
              {histoOuverte ? "Masquer" : "Voir le détail"}
              <ChevronRight
                className={cn("h-3.5 w-3.5 transition-transform", histoOuverte && "rotate-90")}
              />
            </span>
          </button>
          {histoOuverte && (
            <div className="space-y-2 border-t border-border px-4 py-3">
              {history.map((h, i) => (
                <div key={i} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 flex-1 text-sm text-muted-foreground">
                    {TREE[h.nodeKey]!.q}
                  </span>
                  <span className="shrink-0 rounded-full bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground">
                    {h.label}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Phase 1 - créer le dossier (identité, formule, centre) AVANT la qualification.
          Même un cas sans checklist officielle (orientation, référé à un tiers) doit
          pouvoir devenir un dossier - ne serait-ce que pour tracer une consultation
          d'orientation facturée. */}
      {phase === "identite" && (
        <div className="space-y-6">
          <Card className="panel">
            <CardHeader className="flex flex-row items-center gap-3 space-y-0">
              <img src={stampName} alt="" className="h-9 w-9" />
              <CardTitle className="text-base">Créer le dossier</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="text-xs font-medium text-muted-foreground">Type de visa</label>
                <div className="rounded-md border border-dashed border-border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
                  Déterminé par la qualification (Boussole) juste après la création du dossier.
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="text-xs font-medium text-muted-foreground">
                  Origine du client
                </label>
                <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Origine">
                  {(
                    [
                      { v: "site", l: "Vient du site", d: "Formulaire de la landing" },
                      {
                        v: "direct",
                        l: "Directement chez nous",
                        d: "Agence, téléphone, bouche à oreille",
                      },
                    ] as const
                  ).map((o) => (
                    <button
                      key={o.v}
                      type="button"
                      role="radio"
                      aria-checked={origine === o.v}
                      onClick={() => setOrigine(o.v)}
                      className={cn(
                        "flex items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors hover:border-primary hover:bg-accent",
                        origine === o.v ? "border-primary bg-accent" : "border-border",
                      )}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
                          origine === o.v
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-muted-foreground/40",
                        )}
                      >
                        {origine === o.v && <Check className="h-3 w-3" />}
                      </span>
                      <span>
                        <span className="block text-sm font-medium text-foreground">{o.l}</span>
                        <span className="block text-xs text-muted-foreground">{o.d}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="text-xs font-medium text-muted-foreground">Nom du client</label>
                <Input
                  value={nom}
                  onChange={(e) => setNom(e.target.value)}
                  placeholder="Nom complet"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Téléphone</label>
                <Input
                  value={telephone}
                  onChange={(e) => setTelephone(e.target.value)}
                  placeholder="06 00 00 00 00"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Ville</label>
                <Input
                  value={ville}
                  onChange={(e) => setVille(e.target.value)}
                  placeholder="Agadir"
                />
              </div>
              <div className="col-span-2">
                <label className="text-xs font-medium text-muted-foreground">
                  Date de naissance
                </label>
                <Input
                  value={naissance}
                  onChange={(e) => setNaissance(e.target.value)}
                  placeholder="JJ/MM/AAAA"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Départ souhaité</label>
                <Input
                  type="date"
                  value={voyageDebut}
                  onChange={(e) => setVoyageDebut(e.target.value)}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Retour souhaité</label>
                <Input
                  type="date"
                  value={voyageFin}
                  min={voyageDebut || undefined}
                  onChange={(e) => setVoyageFin(e.target.value)}
                />
              </div>
              {voyageDebut && voyageFin && (
                <div className="col-span-2 -mt-1">
                  {dureeSejour !== null && dureeSejour > 0 ? (
                    <p className="text-xs text-muted-foreground">
                      Séjour envisagé :{" "}
                      <span className="font-medium text-foreground">
                        {moisEntre(voyageDebut, voyageFin)} mois
                      </span>{" "}
                      ({dureeSejour} jour{dureeSejour > 1 ? "s" : ""}).
                    </p>
                  ) : (
                    <p className="text-xs text-[var(--stop)]">
                      La date de retour doit être postérieure à la date de départ.
                    </p>
                  )}
                </div>
              )}
              <div className="col-span-2 mt-2 border-t border-border pt-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Passeport
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Facultatif à l'ouverture - à compléter dès que la pièce est entre vos mains.
                </p>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">
                  Numéro de passeport
                </label>
                <Input
                  value={passNumero}
                  onChange={(e) => setPassNumero(e.target.value)}
                  placeholder="AB1234567"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">
                  Lieu de délivrance
                </label>
                <Input
                  value={passLieu}
                  onChange={(e) => setPassLieu(e.target.value)}
                  placeholder="Agadir"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">
                  Date de délivrance
                </label>
                <Input
                  type="date"
                  value={passDelivrance}
                  onChange={(e) => {
                    setPassDelivrance(e.target.value);
                    // Passeport marocain : 5 ans. Proposé seulement si l'agent n'a
                    // pas déjà saisi une expiration à la main.
                    if (!passExpiration) {
                      const suggestion = expirationParDefaut(e.target.value);
                      if (suggestion) setPassExpiration(suggestion);
                    }
                  }}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">
                  Date d'expiration
                </label>
                <Input
                  type="date"
                  value={passExpiration}
                  onChange={(e) => setPassExpiration(e.target.value)}
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  Pré-remplie à 5 ans après la délivrance (passeport marocain) - modifiable.
                </p>
              </div>
              {passExpiration && voyageFin && (
                <div className="col-span-2 -mt-1">
                  {(() => {
                    const min = new Date(voyageFin);
                    min.setMonth(min.getMonth() + 3);
                    const ok = new Date(passExpiration).getTime() >= min.getTime();
                    return ok ? (
                      <p className="text-xs text-muted-foreground">
                        Validité du passeport conforme (≥ 3 mois après le retour).
                      </p>
                    ) : (
                      <p className="text-xs text-[var(--stop)]">
                        Passeport insuffisamment valide : il doit rester valable au moins 3 mois
                        après la date de retour.
                      </p>
                    );
                  })()}
                </div>
              )}
              <div className="col-span-2">
                <label className="text-xs font-medium text-muted-foreground">Centre de dépôt</label>
                <Select value={centre} onValueChange={(v) => setCentre(v as Centre)}>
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
              <div className="col-span-2">
                <div className="text-xs font-medium text-muted-foreground">Pack ou services</div>
                <div className="mt-1 rounded-xl border border-border p-3">
                  <ChoixFormule value={formule} onChange={setFormule} />
                </div>
              </div>
              <div className="col-span-2">
                <label className="text-xs font-medium text-muted-foreground">
                  Modalité de paiement
                </label>
                <ChoixModalite
                  value={{ modalite, acompteManuel }}
                  prix={prixFormule(formule.pack, formule.services, formule.prixManuel)}
                  onChange={(v) => {
                    setModalite(v.modalite);
                    setAcompteManuel(v.acompteManuel);
                  }}
                />
              </div>
              <div className="col-span-2 space-y-2 pt-2">
                {/* Les questions sont facultatives : certains clients viennent sans
                    passer par la Boussole. Le dossier reste alors « à qualifier ». */}
                <div className="grid gap-2 sm:grid-cols-2">
                  <Button
                    className="w-full"
                    disabled={identiteIncomplete}
                    onClick={() => void creerDossier(true)}
                  >
                    Créer et poser les questions
                  </Button>
                  <Button
                    variant="outline"
                    className="w-full"
                    disabled={identiteIncomplete}
                    onClick={() => void creerDossier(false)}
                  >
                    Créer sans les questions
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Sans les questions, le type de visa et la liste des pièces restent à déterminer :
                  la qualification peut être reprise plus tard depuis la fiche.
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {phase === "questions" && !result && (
        <>
          {/* Progression - la page ne s'allonge plus, on avance de diapo en diapo. */}
          <div className="flex items-center justify-between gap-4">
            <div className="text-sm font-medium text-foreground">
              Question {history.length + 1}
              {history.length > 0 && (
                <span className="ml-2 text-xs font-normal text-muted-foreground">
                  {diapo < history.length
                    ? `· vous relisez la réponse ${diapo + 1}`
                    : `· ${history.length} réponse${history.length > 1 ? "s" : ""} donnée${history.length > 1 ? "s" : ""}`}
                </span>
              )}
            </div>
            {history.length > 0 && (
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => emblaApi?.scrollPrev()}
                  disabled={!peutReculer}
                  aria-label="Relire la réponse précédente"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => emblaApi?.scrollNext()}
                  disabled={!peutAvancer}
                  aria-label="Revenir à la question en cours"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            )}
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary transition-all duration-300"
              style={{ width: `${((diapo + 1) / (history.length + 1)) * 100}%` }}
            />
          </div>

          <div className="overflow-hidden" ref={emblaRef}>
            <div className="flex items-start">
              {/* Réponses déjà données - consultables en glissant, non modifiables ici. */}
              {history.map((h, i) => (
                <div key={i} className="min-w-0 flex-[0_0_100%] pr-4">
                  <Card className="panel border-dashed">
                    <CardHeader>
                      <div className="ref text-muted-foreground">Réponse {i + 1}</div>
                      <CardTitle className="text-lg">{TREE[h.nodeKey]!.q}</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <span className="inline-block rounded-full bg-secondary px-3 py-1.5 text-sm font-medium text-secondary-foreground">
                        {h.label}
                      </span>
                      <p className="mt-3 text-xs text-muted-foreground">
                        Pour modifier cette réponse, revenez à la question en cours puis utilisez «
                        Question précédente ».
                      </p>
                    </CardContent>
                  </Card>
                </div>
              ))}

              {/* Question en cours - toujours la dernière diapo. */}
              <div className="min-w-0 flex-[0_0_100%] pr-4">
                <Card className="panel">
                  <CardHeader>
                    <CardTitle className="text-lg">{node.q}</CardTitle>
                    {node.help && <p className="pt-1 text-sm text-muted-foreground">{node.help}</p>}
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {node.fields ? (
                      <>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          {node.fields.map((f) => (
                            <div
                              key={f.key}
                              className={node.fields!.length === 1 ? "sm:col-span-2" : ""}
                            >
                              <label className="text-xs font-medium text-muted-foreground">
                                {f.label}
                              </label>
                              <Input
                                type={f.type === "date" ? "date" : "text"}
                                placeholder={f.placeholder}
                                value={fieldValues[f.key] ?? ""}
                                onChange={(e) =>
                                  setFieldValues((v) => ({ ...v, [f.key]: e.target.value }))
                                }
                              />
                            </div>
                          ))}
                          <Calcul59Mois
                            obtention={
                              fieldValues[
                                node.fields.find((f) => f.calcul === "visa_59_mois")?.key ?? ""
                              ]
                            }
                            reference={
                              fieldValues[
                                node.fields.find((f) => f.calcul === "visa_59_mois_reference")
                                  ?.key ?? ""
                              ]
                            }
                          />
                        </div>
                        <Button onClick={submitFields} className="mt-2 w-full">
                          Continuer
                        </Button>
                      </>
                    ) : (
                      <>
                        {node.opts!.map((opt, i) => {
                          const coche = multiSel.includes(i);
                          return (
                            <button
                              key={i}
                              onClick={() => (node.multi ? toggleMulti(i) : choose(opt))}
                              role={node.multi ? "checkbox" : undefined}
                              aria-checked={node.multi ? coche : undefined}
                              className={cn(
                                "flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm font-medium text-foreground transition-colors hover:border-primary hover:bg-accent",
                                coche ? "border-primary bg-accent" : "border-border",
                              )}
                            >
                              <span
                                aria-hidden
                                className={cn(
                                  "flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                                  coche
                                    ? "border-primary bg-primary text-primary-foreground"
                                    : "border-muted-foreground/40",
                                )}
                              >
                                {coche && <Check className="h-3 w-3" />}
                              </span>
                              {opt.l}
                            </button>
                          );
                        })}
                        {node.multi && (
                          <Button onClick={submitMulti} disabled={multiSel.length === 0}>
                            Continuer
                          </Button>
                        )}
                      </>
                    )}
                    {history.length > 0 && (
                      <Button variant="ghost" size="sm" onClick={retour} className="mt-2">
                        <ArrowLeft className="h-3.5 w-3.5" /> Question précédente
                      </Button>
                    )}
                  </CardContent>
                </Card>
              </div>
            </div>
          </div>
        </>
      )}

      {phase === "resultat" && result && (
        <div className="space-y-6">
          <Card className="panel">
            <CardHeader>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  {result.c.level === "standard" && (
                    <img src={stampApproved} alt="" className="h-10 w-10" />
                  )}
                  <CardTitle className="text-lg">{result.c.title}</CardTitle>
                </div>
                <NiveauBadge level={result.c.level} />
              </div>
              <p className="text-sm text-muted-foreground">{result.c.cat}</p>
              {(profile.minor || familyRelated(result.caseKey, profile)) && (
                <div className="flex items-center gap-4 pt-1">
                  {familyRelated(result.caseKey, profile) && (
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <img src={stampFamily} alt="" className="h-6 w-6" /> Dossier familial
                    </span>
                  )}
                  {profile.minor && (
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <img src={stampChild} alt="" className="h-6 w-6" /> Mineur dans le dossier
                    </span>
                  )}
                </div>
              )}
            </CardHeader>
            <CardContent className="space-y-4">
              {result.c.docs.length > 0 && (
                <div>
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Pièces officielles France-Visas ({result.c.docs.length})
                  </div>
                  <ul className="space-y-1.5">
                    {result.c.docs.map((doc, i) => (
                      <li key={i} className="text-sm text-foreground">
                        · {doc}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {result.c.extra.length > 0 && (
                <div>
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Recommandations Eiden
                  </div>
                  <ul className="space-y-1.5">
                    {result.c.extra.map((doc, i) => (
                      <li key={i} className="text-sm text-muted-foreground">
                        · {doc}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {result.c.notes.length > 0 && (
                <div className="border-l-2 border-[var(--info)] pl-3">
                  <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--info)]">
                    Points de vigilance
                  </div>
                  <ul className="space-y-1">
                    {result.c.notes.map((n, i) => (
                      <li key={i} className="text-xs text-foreground/80">
                        {n}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {result.c.docs.length === 0 && result.c.extra.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  Ce cas ne fait pas l'objet d'une checklist Eiden Visa - voir les points de
                  vigilance ci-dessus pour l'orientation à donner au client.
                </p>
              )}
            </CardContent>
          </Card>

          <Button variant="ghost" size="sm" onClick={retour}>
            <ArrowLeft className="h-3.5 w-3.5" /> Revenir sur la dernière question
          </Button>

          <Button
            variant="default"
            className="w-full"
            disabled={enregistrementEnCours}
            onClick={() => void enregistrerQualification()}
          >
            {enregistrementEnCours
              ? "Enregistrement…"
              : dossierId
                ? "Enregistrer la qualification"
                : "Créer le dossier"}
          </Button>
        </div>
      )}
    </div>
  );
}
