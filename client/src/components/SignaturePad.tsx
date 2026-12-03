import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { Box } from "@mui/material";

export type SignaturePadHandle = {
  clear: () => void;
  /** PNG data URL, or null when nothing has been drawn. */
  toDataUrl: () => string | null;
};

type Props = { height?: number; onChange?: (hasInk: boolean) => void };

/** Finger, pen or mouse signature box. No library: a canvas with pointer events. */
const SignaturePad = forwardRef<SignaturePadHandle, Props>(function SignaturePad({ height = 180, onChange }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const hasInk = useRef(false);
  const lastWidth = useRef(0);

  function setup() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Sharp lines on high-density screens: draw at device pixels, display at CSS pixels.
    const ratio = window.devicePixelRatio || 1;
    const { width } = canvas.getBoundingClientRect();
    lastWidth.current = width;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const context = canvas.getContext("2d")!;
    context.scale(ratio, ratio);
    context.lineWidth = 2.4;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = "#10241A";
    hasInk.current = false;
    onChange?.(false);
  }

  useEffect(() => {
    setup();
    // Only a real width change (e.g. a rotated phone) resets it, not tiny layout shifts.
    const observer = new ResizeObserver(() => {
      const width = canvasRef.current?.getBoundingClientRect().width ?? 0;
      if (Math.abs(width - lastWidth.current) > 40) setup();
    });
    if (canvasRef.current) observer.observe(canvasRef.current);
    return () => observer.disconnect();
  }, [height]);

  useImperativeHandle(ref, () => ({
    clear: setup,
    toDataUrl: () => (hasInk.current && canvasRef.current ? canvasRef.current.toDataURL("image/png") : null)
  }));

  function point(event: React.PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function start(event: React.PointerEvent<HTMLCanvasElement>) {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drawing.current = true;
    last.current = point(event);
    const context = event.currentTarget.getContext("2d")!;
    context.beginPath();
    context.arc(last.current.x, last.current.y, 1.2, 0, Math.PI * 2);
    context.fillStyle = "#10241A";
    context.fill();
  }

  function move(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current || !last.current) return;
    const next = point(event);
    const context = event.currentTarget.getContext("2d")!;
    context.beginPath();
    context.moveTo(last.current.x, last.current.y);
    context.lineTo(next.x, next.y);
    context.stroke();
    last.current = next;
    if (!hasInk.current) {
      hasInk.current = true;
      onChange?.(true);
    }
  }

  function end() {
    drawing.current = false;
    last.current = null;
  }

  return (
    <Box
      component="canvas"
      ref={canvasRef}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onPointerLeave={end}
      sx={{
        display: "block",
        width: "100%",
        height,
        bgcolor: "#fff",
        border: 2,
        borderStyle: "dashed",
        borderColor: "divider",
        borderRadius: 2,
        cursor: "crosshair",
        // Without this a finger scrolls the page instead of drawing.
        touchAction: "none"
      }}
    />
  );
});

export default SignaturePad;
