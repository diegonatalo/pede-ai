import { describe, expect, it } from "vitest";
import { staffShortcut } from "@/lib/staff-shortcut";

describe("staffShortcut", () => {
  it("abre a tela da equipe do próprio restaurante", () => {
    expect(staffShortcut("cantina-do-ze", "garcom")).toMatchObject({
      id: "/r/cantina-do-ze/garcom",
      start_url: "/r/cantina-do-ze/garcom",
      short_name: "Garçom",
    });
  });

  it("recusa tela ou endereço que não existe", () => {
    expect(staffShortcut("cantina-do-ze", "mesa")).toBeNull();
    expect(staffShortcut("cantina-do-ze", "constructor")).toBeNull();
    expect(staffShortcut("../conta", "garcom")).toBeNull();
  });
});
