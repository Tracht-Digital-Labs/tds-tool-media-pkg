/** @vitest-environment jsdom */
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ImageCheck from "./ImageCheck";
import { jpeg, join, png, pngChunk } from "./image-check/testFiles";

const revoke = vi.fn();

beforeEach(() => {
  let count = 0;
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => `blob:${++count}`, revokeObjectURL: revoke }));
});
afterEach(() => {
  cleanup();
  revoke.mockClear();
});

const choose = (label: RegExp, ...file: ConstructorParameters<typeof File>) =>
  userEvent.setup({ applyAccept: false }).upload(screen.getByLabelText(label), new File(...file));

const labelled = png(pngChunk("tEXt", join("Comment", [0], "KI-generiert")));

describe("ImageCheck", () => {
  it("shows what the file says and where", async () => {
    render(<ImageCheck />);
    await choose(/Bild auswählen/, [labelled], "a.png", { type: "image/png" });
    expect(await screen.findByText(/enthält Angaben zu künstlicher Intelligenz/)).toBeTruthy();
    expect(screen.getByText("In der Datei steht: „KI-generiert“")).toBeTruthy();
    expect(screen.getByText("Fundort: Textfeld der Datei")).toBeTruthy();
  });

  it("never presents an empty result as proof or as success", async () => {
    const { container } = render(<ImageCheck />);
    await choose(/Bild auswählen/, [jpeg({})], "a.jpg", { type: "image/jpeg" });
    expect(await screen.findByText(/beweist nicht, dass das Bild echt oder unverändert ist/)).toBeTruthy();
    expect(container.querySelector(".tds-alert--success")).toBeNull();
  });

  it("offers error levels for JPEG only", async () => {
    render(<ImageCheck />);
    await choose(/Bild auswählen/, [jpeg({})], "a.jpg", { type: "image/jpeg" });
    expect(await screen.findByRole("button", { name: "Fehlerstufen berechnen" })).toBeTruthy();
    await choose(/Bild auswählen/, [labelled], "a.png", { type: "image/png" });
    await screen.findByText(/KI-generiert/);
    expect(screen.queryByRole("button", { name: "Fehlerstufen berechnen" })).toBeNull();
  });

  it("explains formats it cannot read and withdraws the old result", async () => {
    render(<ImageCheck />);
    await choose(/Bild auswählen/, [labelled], "a.png", { type: "image/png" });
    await screen.findByText(/KI-generiert/);
    await choose(/Bild auswählen/, [join([0, 0, 0, 24], "ftypheic")], "a.heic", { type: "" });
    expect(await screen.findByText(/HEIC-Fotos vom iPhone/)).toBeTruthy();
    expect(screen.queryByText(/KI-generiert/)).toBeNull();
    expect(revoke).toHaveBeenCalledWith("blob:1");
    await choose(/Bild auswählen/, ["text"], "a.pdf", { type: "application/pdf" });
    expect(await screen.findByText(/HEIC-Fotos vom iPhone/)).toBeTruthy();
  });

  it("speaks English on the English page", async () => {
    render(<ImageCheck lang="en" />);
    await choose(/Choose an image/, [jpeg({})], "a.jpg", { type: "image/jpeg" });
    expect(await screen.findByText(/does not prove that the image is genuine/)).toBeTruthy();
  });
});
