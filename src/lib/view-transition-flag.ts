// Marca <html> con `vt-running` mientras dura una View Transition (abrir el
// devocional, volver a la Biblia desde las pestañas…).
//
// Por qué (nov. 2026, «la barra se ve transparente de más un segundo al abrir
// el devocional»): durante la transición el navegador pinta FOTOS de las dos
// páginas y el `backdrop-filter` del vidrio NO se aplica dentro de ellas: la
// barra inferior, la pastilla del lector y el mini reproductor salían como un
// velo casi transparente con el texto de detrás nítido hasta que acababa la
// animación. Con la clase, el CSS les pone un fondo casi opaco que imita el
// vidrio desenfocado (styles.css, `html.vt-running`) solo mientras dura.
//
// Se envuelve `document.startViewTransition` (lo llama TanStack Router con
// `viewTransition: true`): la clase se pone ANTES de la foto de la página
// vieja, así ambas fotos llevan el mismo material, y se quita al terminar.

let installed = false;

export function installViewTransitionFlag(): void {
  if (installed || typeof document === "undefined") return;
  type Start = (arg?: unknown) => { finished: Promise<void> };
  const doc = document as unknown as { startViewTransition?: Start };
  const original = doc.startViewTransition?.bind(document);
  if (!original) return;
  installed = true;
  const html = document.documentElement;
  let running = 0;
  doc.startViewTransition = (arg?: unknown) => {
    running++;
    html.classList.add("vt-running");
    const done = () => {
      running = Math.max(0, running - 1);
      if (running === 0) html.classList.remove("vt-running");
    };
    try {
      const t = original(arg);
      t.finished.then(done, done);
      return t;
    } catch (e) {
      done();
      throw e;
    }
  };
}
