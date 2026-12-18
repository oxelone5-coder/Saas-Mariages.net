"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import TactileSheet from "@/components/ui/tactile-sheet";
import { TactileButton } from "@/components/ui/tactile-button";
import { requalifyMail } from "@/app/(app)/dashboard/emails/actions";

type Row = {
  id: number;
  sender: string | null;
  subject: string | null;
  receivedAt: Date | string | null;
  createdAt: Date | string | null;
  category: string;
  decidedBy: string | null;
  reason: string | null;
  labeled: boolean;
  leadId: number | null;
  coupleName: string | null;
};

type MailContent = { body: string | null; error: string | null };

const CATEGORY_LABELS: Record<string, string> = {
  demande: "Demandes",
  couple: "Conversations",
  administratif: "Administratif",
  publicite: "Publicités",
  autre: "Autres",
};

// Qui a rangé l'e-mail, en clair.
const DECIDED_LABELS: Record<string, string> = { regle: "Règles", ia: "IA", defaut: "Par défaut", utilisateur: "Validation humaine" };

const dateOf = (row: Row) => new Date(row.receivedAt ?? row.createdAt ?? Date.now());

export function EmailsTable({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [selected, setSelected] = React.useState<Row | null>(null);
  const [content, setContent] = React.useState<MailContent | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [pending, startTransition] = React.useTransition();
  const [actionError, setActionError] = React.useState<string | null>(null);

  // Le contenu n'est pas stocké par Aumatly : il est relu dans Gmail à l'ouverture, avec la connexion du prestataire.
  React.useEffect(() => {
    if (!selected) {
      setContent(null);
      return;
    }
    let active = true;
    setLoading(true);
    setContent(null);
    fetch(`/api/emails/${selected.id}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!active) return;
        if (!res.ok) setContent({ body: null, error: data?.error ?? "Impossible de charger ce message." });
        else setContent({ body: data?.body ?? null, error: data?.bodyError ?? null });
      })
      .catch(() => {
        if (active) setContent({ body: null, error: "Impossible de charger ce message : vérifiez votre connexion." });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selected]);

  const handleRequalify = (category: string) => {
    if (!selected) return;
    setActionError(null);
    startTransition(async () => {
      const result = await requalifyMail(selected.id, category as never);
      if (result.error) { setActionError(result.error); return; }
      setSelected(null);
      router.refresh();
    });
  };

  return (
    <>
      <div className="overflow-hidden rounded-lg border bg-card">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-muted-foreground text-left text-xs">
              <tr>
                <th className="w-1/2 px-4 py-3 font-medium sm:px-5">E-mail</th>
                <th className="hidden px-3 py-3 font-medium sm:table-cell">Catégorie</th>
                <th className="hidden px-3 py-3 font-medium md:table-cell">Tri par</th>
                <th className="hidden px-3 py-3 font-medium lg:table-cell">Libellé Gmail</th>
                <th className="px-4 py-3 text-right font-medium sm:px-5">Reçu</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((email) => (
                <tr
                  key={email.id}
                  className="hover:bg-muted/30 cursor-pointer"
                  tabIndex={0}
                  role="button"
                  aria-label={`Lire l’e-mail : ${email.subject || "sans objet"}`}
                  onClick={() => setSelected(email)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setSelected(email);
                    }
                  }}
                >
                  <td className="max-w-0 px-4 py-3.5 sm:px-5">
                    <p className="truncate font-medium">{email.subject || "(sans objet)"}</p>
                    <p className="text-muted-foreground mt-1 truncate text-xs">
                      {email.sender || "Expéditeur inconnu"}
                      {email.leadId && email.coupleName ? <>, demande de {email.coupleName}</> : null}
                    </p>
                    {email.reason && <p className="text-muted-foreground mt-1 line-clamp-2 text-xs">{email.reason}</p>}
                  </td>
                  <td className="hidden px-3 py-3.5 sm:table-cell">
                    <Badge variant={email.category === "demande" ? "success" : "muted"}>
                      {CATEGORY_LABELS[email.category] ?? email.category}
                    </Badge>
                  </td>
                  <td className="text-muted-foreground hidden px-3 py-3.5 md:table-cell">{email.decidedBy ? DECIDED_LABELS[email.decidedBy] ?? email.decidedBy : "—"}</td>
                  <td className="hidden px-3 py-3.5 lg:table-cell">
                    {email.labeled ? <span className="text-success text-xs">Synchronisé dans Gmail</span> : <Badge variant="warning">{email.reason?.startsWith("À valider — ") ? "Proposition à valider" : "Libellé à réessayer"}</Badge>}
                  </td>
                  <td className="text-muted-foreground whitespace-nowrap px-4 py-3.5 text-right text-xs sm:px-5">
                    {dateOf(email).toLocaleString("fr-FR")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {selected && (
        <TactileSheet open onOpenChange={(open) => { if (!open) setSelected(null); }} className="w-full max-w-[580px]" aria-describedby={undefined}>
          <div className="flex h-full flex-col overflow-y-auto p-6">
            <div className="mb-4 flex items-start justify-between gap-3 pr-8">
              <div className="min-w-0 flex-1">
                <h2 className="font-display break-words text-lg font-semibold">{selected.subject || "(sans objet)"}</h2>
                <p className="text-muted-foreground mt-1 break-words text-sm">{selected.sender || "Expéditeur inconnu"}</p>
                <p className="text-muted-foreground text-xs">
                  {new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(dateOf(selected))}
                </p>
              </div>
            </div>

            {selected.reason && <p className="text-muted-foreground mb-4 text-xs">Tri : {selected.reason}</p>}

            <div className="min-h-[200px] flex-1 overflow-x-hidden whitespace-pre-wrap break-words rounded-lg border bg-card p-4 text-sm" aria-live="polite">
              {loading
                ? "Chargement du message…"
                : content?.body ?? content?.error ?? "Corps du message indisponible."}
            </div>

            <div className="mt-6 flex flex-wrap gap-2 border-t pt-4">
              <p className="text-muted-foreground w-full text-xs">Ce n’est pas la bonne catégorie ?</p>
              {(["demande", "couple", "administratif", "publicite"] as const).map((cat) => (
                <TactileButton
                  key={cat}
                  variant={selected.category === cat ? "primary" : "secondary"}
                  size="sm"
                  disabled={pending}
                  onClick={() => handleRequalify(cat)}
                >
                  {CATEGORY_LABELS[cat]}
                </TactileButton>
              ))}
            </div>

            {actionError && <p className="mt-3 text-sm text-destructive" role="alert">{actionError}</p>}

            {selected.leadId && selected.coupleName ? (
              <div className="mt-4">
                <Button asChild variant="outline" size="sm" className="w-auto">
                  <a href={`/dashboard/demandes/${selected.leadId}`}>Ouvrir la demande de {selected.coupleName}</a>
                </Button>
              </div>
            ) : null}
          </div>
        </TactileSheet>
      )}
    </>
  );
}
