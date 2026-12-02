'use client';

import { useEffect } from 'react';

// Los lectores de código de barras USB o Bluetooth funcionan como un teclado: escriben el código muy
// rápido y terminan con Enter. No hace falta ningún driver; alcanza con que el foco esté en un campo.

const clean = (text) => String(text ?? '').replace(/\s+/g, '');

// Producto cuyo código de barras (o, si no, su código interno) coincide exactamente con lo escaneado.
export function findByCode(products, text) {
  const code = clean(text);
  if (!code) return null;
  const lower = code.toLowerCase();
  return (
    products.find((p) => p.barcode === code) ??
    products.find((p) => p.code && clean(p.code).toLowerCase() === lower) ??
    null
  );
}

const isEditable = (el) =>
  el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

// Si se escanea con el foco fuera de un campo (p. ej. después de tocar un botón), lo que escribe el lector
// se lleva al campo indicado en lugar de perderse. Se desactiva con `enabled` (p. ej. con un modal abierto).
export function useScanFocus(inputRef, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (e) => {
      const input = inputRef.current;
      if (!input || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.length !== 1 || isEditable(document.activeElement)) return;
      if (document.querySelector('.modal-backdrop, [role="dialog"]')) return;
      e.preventDefault();
      input.focus();
      // El primer carácter se escribe a mano; los siguientes ya llegan al campo con foco.
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, input.value + e.key);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inputRef, enabled]);
}

// Pitido corto para avisar sin mirar la pantalla: agudo si se agregó, grave si no se encontró.
let audio;
export function beep(ok = true) {
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.frequency.value = ok ? 1500 : 300;
    gain.gain.value = 0.08;
    osc.connect(gain).connect(audio.destination);
    osc.start();
    osc.stop(audio.currentTime + (ok ? 0.08 : 0.3));
  } catch {}
}
