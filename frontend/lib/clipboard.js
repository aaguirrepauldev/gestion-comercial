// Copia texto al portapapeles. Usa la API moderna cuando está disponible y,
// si falla (permisos del navegador, contexto no seguro, iframes, etc.), cae
// al método clásico con un textarea oculto. Devuelve true si se pudo copiar.
export async function copyText(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // seguimos con el respaldo
    }
  }
  return legacyCopy(text);
}

function legacyCopy(text) {
  if (typeof document === 'undefined') return false;
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '0';
  ta.style.left = '0';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  const prevFocus = document.activeElement;
  ta.focus();
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus();
  return ok;
}

// Selecciona el contenido de un elemento para que el usuario pueda copiarlo a mano.
export function selectElementText(el) {
  if (!el || typeof window === 'undefined') return;
  const range = document.createRange();
  range.selectNodeContents(el);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}
