'use client';

import { useEffect, useRef, useState } from 'react';
import Modal from '@/components/Modal';

// Lee códigos de barras con la cámara del celular, la tablet o la notebook (sirve en iPhone con Safari).
// El navegador solo deja usar la cámara en sitios https (o en localhost).
// `onDetected(code)` recibe cada código leído y devuelve un texto opcional para mostrar debajo del video
// ({ ok, text }); con `keepOpen` la cámara sigue leyendo para escanear varios productos seguidos.
const REPEAT_MS = 1500; // el mismo código seguido no se cuenta dos veces si la cámara sigue apuntándolo

export default function CameraScanner({ title = 'Escanear con la cámara', onDetected, onClose }) {
  const videoRef = useRef(null);
  const last = useRef({ code: '', at: 0 });
  const handler = useRef(onDetected);
  handler.current = onDetected;
  const [error, setError] = useState('');
  const [status, setStatus] = useState(null);

  useEffect(() => {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError('El navegador solo permite usar la cámara si la página se abre con https.');
      return;
    }
    let controls;
    let cancelled = false;
    (async () => {
      try {
        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
          import('@zxing/browser'),
          import('@zxing/library'),
        ]);
        const hints = new Map([
          [
            DecodeHintType.POSSIBLE_FORMATS,
            [
              BarcodeFormat.EAN_13,
              BarcodeFormat.EAN_8,
              BarcodeFormat.UPC_A,
              BarcodeFormat.UPC_E,
              BarcodeFormat.CODE_128,
              BarcodeFormat.CODE_39,
              BarcodeFormat.ITF,
              BarcodeFormat.QR_CODE,
            ],
          ],
        ]);
        const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 150 });
        const video = videoRef.current;
        if (cancelled || !video) return;
        controls = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: 'environment' } }, audio: false },
          video,
          (result) => {
            if (!result) return;
            const code = result.getText();
            const now = Date.now();
            if (code === last.current.code && now - last.current.at < REPEAT_MS) {
              last.current.at = now;
              return;
            }
            last.current = { code, at: now };
            const shown = handler.current(code);
            if (shown) setStatus(shown);
          }
        );
        if (cancelled) controls.stop();
      } catch (err) {
        if (cancelled) return;
        setError(
          err?.name === 'NotAllowedError'
            ? 'No se dio permiso para usar la cámara. Habilitalo en los ajustes del navegador y volvé a intentar.'
            : err?.name === 'NotFoundError'
              ? 'No se encontró ninguna cámara en este equipo.'
              : `No se pudo abrir la cámara (${err?.message ?? err}).`
        );
      }
    })();
    return () => {
      cancelled = true;
      controls?.stop();
    };
  }, []);

  return (
    <Modal title={title} onClose={onClose}>
      {error ? (
        <div className="alert error">{error}</div>
      ) : (
        <>
          <div className="camera-box">
            <video ref={videoRef} muted playsInline autoPlay />
            <div className="camera-guide" aria-hidden="true" />
          </div>
          <p className="small muted">Apuntá al código de barras y mantené el celular quieto unos segundos.</p>
        </>
      )}
      {status && <div className={`alert ${status.ok ? 'ok' : 'error'}`}>{status.text}</div>}
      <div className="form-actions">
        <button type="button" className="btn primary" onClick={onClose}>
          Listo
        </button>
      </div>
    </Modal>
  );
}
