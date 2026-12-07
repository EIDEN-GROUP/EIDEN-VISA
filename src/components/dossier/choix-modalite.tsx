import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  MODALITES,
  MODALITE_LABEL,
  erreurAcompteManuel,
  mad,
  modaliteDetail,
  type Modalite,
} from "@/lib/dossier-model";

export interface ChoixModaliteValue {
  modalite: Modalite;
  /** Acompte saisi (modalité `libre`), `null` sinon. `NaN` = champ encore vide. */
  acompteManuel: number | null;
}

/**
 * Sélecteur de modalité de paiement. Avec « Acompte libre », l'agent saisit le montant
 * réellement versé par le client (ex. 1 000 MAD) et voit le reste à payer (prix - acompte).
 */
export function ChoixModalite({
  value,
  prix,
  onChange,
  disabled = false,
}: {
  value: ChoixModaliteValue;
  /** Prix de la formule (catalogue ou manuel) - sert à calculer le reste à payer. */
  prix: number;
  onChange: (v: ChoixModaliteValue) => void;
  disabled?: boolean;
}) {
  const libre = value.modalite === "libre";
  const erreur = erreurAcompteManuel(value.modalite, value.acompteManuel, prix);
  return (
    <div className="space-y-2">
      <Select
        value={value.modalite}
        disabled={disabled}
        onValueChange={(v) =>
          onChange({
            modalite: v as Modalite,
            acompteManuel: v === "libre" ? (value.acompteManuel ?? Number.NaN) : null,
          })
        }
      >
        <SelectTrigger className="mt-1">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {MODALITES.map((m) => (
            <SelectItem key={m} value={m}>
              {MODALITE_LABEL[m]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {libre && (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-medium text-muted-foreground">Acompte versé (MAD)</label>
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={Math.max(1, prix - 1)}
              step={1}
              disabled={disabled}
              value={
                value.acompteManuel === null || Number.isNaN(value.acompteManuel)
                  ? ""
                  : value.acompteManuel
              }
              onChange={(e) =>
                onChange({
                  modalite: "libre",
                  acompteManuel: e.target.value === "" ? Number.NaN : Number(e.target.value),
                })
              }
              aria-invalid={erreur !== null}
            />
          </div>
          <div>
            <div className="text-xs font-medium text-muted-foreground">Reste à payer</div>
            <div className="mt-2 text-sm font-semibold text-foreground">
              {erreur || !Number.isFinite(prix) ? "-" : mad(prix - value.acompteManuel!)}
            </div>
          </div>
        </div>
      )}
      {erreur ? (
        <p className="text-xs text-destructive">{erreur}</p>
      ) : (
        <p className="text-xs text-muted-foreground">{modaliteDetail(value.modalite)}</p>
      )}
    </div>
  );
}
