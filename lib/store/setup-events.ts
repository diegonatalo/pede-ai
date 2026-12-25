import type { EventType, SetupScope } from "@/types/store";

/**
 * Eventos que mudam o que se edita inteiro (cardápio e salão). O `seq` do último deles serve de versão:
 * quem grava confere que é o mesmo de quando leu. Abrir mesa conta no salão, para uma mesa que acabou de
 * abrir não ser arquivada.
 */
export const SETUP_EVENTS: Record<SetupScope, readonly EventType[]> = {
  menu: ["menu_updated", "item_availability_changed"],
  floor: ["floor_updated", "session_opened"],
};
