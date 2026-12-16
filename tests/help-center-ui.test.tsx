import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const actions = vi.hoisted(() => ({
  askAssistantAction: vi.fn(async () => ({ answer: "Ouvrez Paramètres › Profils, puis « Connecter un appareil ».", articles: [{ slug: "qr-code-appareil", title: "Connecter un appareil à un profil par QR code", summary: "Scannez le QR code." }], resolved: true, note: null })),
  createTicketAction: vi.fn(async (_state: unknown, _form: FormData) => ({})),
  replyTicketAction: vi.fn(),
  closeTicketAction: vi.fn(),
}));
vi.mock("@/app/(app)/dashboard/aide/actions", () => actions);
vi.mock("next/link", () => ({ default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => <a href={href} {...props}>{children}</a> }));

import { HelpCenter } from "@/components/app/support/help-center";

describe("Centre d’aide", () => {
  beforeEach(() => vi.clearAllMocks());

  it("la recherche montre les articles au fil de la frappe ; un sujet liste les siens", async () => {
    const user = userEvent.setup();
    render(<HelpCenter tickets={[]} />);
    await user.type(screen.getByRole("searchbox", { name: "Rechercher dans l’aide" }), "relance");
    const found = screen.getByRole("region", { name: "Articles trouvés" });
    expect(within(found).getByRole("link", { name: /Relancer les clients qui ne répondent pas/ })).toHaveAttribute("href", "/dashboard/aide/relances");
    await user.click(screen.getByRole("button", { name: /Équipe et profils/ }));
    expect(screen.getByRole("list", { name: "Articles : Équipe et profils" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Connecter un appareil à un profil par QR code/ })).toBeInTheDocument();
  });

  it("« Demander » : l’assistant répond à partir des articles, puis l’équipe peut prendre le relais", async () => {
    const user = userEvent.setup();
    render(<HelpCenter tickets={[]} />);
    await user.type(screen.getByRole("searchbox", { name: "Rechercher dans l’aide" }), "connecter un téléphone");
    await user.click(screen.getByRole("button", { name: "Demander" }));
    expect(actions.askAssistantAction).toHaveBeenCalledWith("connecter un téléphone");
    const answer = await screen.findByRole("region", { name: "Réponse de l’assistant" });
    // La région existe dès l’attente (« asking ») : on attend la réponse finale, pas seulement la section.
    expect(await within(answer).findByText("Ouvrez Paramètres › Profils, puis « Connecter un appareil ».")).toBeInTheDocument();
    expect(within(answer).getByRole("link", { name: /Connecter un appareil à un profil par QR code/ })).toHaveAttribute("href", "/dashboard/aide/qr-code-appareil");
    await user.click(within(answer).getByRole("button", { name: "Écrire à l’équipe" }));
    const dialog = screen.getByRole("dialog", { name: "Écrire à l’équipe Aumatly" });
    expect(within(dialog).getByLabelText("Titre")).toHaveValue("connecter un téléphone");
    expect(within(dialog).getByLabelText("Sujet")).toHaveValue("equipe");
    await user.click(within(dialog).getByRole("button", { name: "Envoyer la demande" }));
    const form = actions.createTicketAction.mock.calls[0]![1];
    expect(form.get("assistant")).toBe("Ouvrez Paramètres › Profils, puis « Connecter un appareil ».");
    expect(String(form.get("message"))).toContain("connecter un téléphone");
  });

  it("les demandes d’assistance avec leur état", () => {
    render(<HelpCenter tickets={[{ id: 4, subject: "QR code refusé", status: "attente_utilisateur", updatedAt: "2026-11-07T10:00:00.000Z" }]} />);
    const link = screen.getByRole("link", { name: /QR code refusé/ });
    expect(link).toHaveAttribute("href", "/dashboard/aide/demandes/4");
    expect(within(link).getByText("En attente de votre réponse")).toBeInTheDocument();
  });
});
