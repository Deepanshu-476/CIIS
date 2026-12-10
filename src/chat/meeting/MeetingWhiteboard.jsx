import React, { useCallback, useEffect, useRef, useState } from "react";
import { Eraser, Trash2, Undo2, X } from "lucide-react";

const COLORS = ["#111827", "#dc2626", "#2563eb", "#16a34a", "#f59e0b", "#7c3aed"];
const ERASER = "#ffffff";
const SIZES = [{ label: "Thin", value: 3 }, { label: "Thick", value: 8 }];
const SEND_EVERY_MS = 60;

// Shared whiteboard. Points are stored as 0..1 of the board, so every screen size draws the same.
export default function MeetingWhiteboard({ socket, callId, currentUserId, isHost, initialStrokes = [], onClose }) {
    const canvasRef = useRef(null);
    const wrapRef = useRef(null);
    const strokesRef = useRef(initialStrokes.map(stroke => ({ ...stroke, points: [...stroke.points] })));
    const drawingRef = useRef(null);
    const pendingRef = useRef([]);
    const sendTimerRef = useRef(null);
    const [color, setColor] = useState(COLORS[0]);
    const [size, setSize] = useState(SIZES[0].value);
    const [, setVersion] = useState(0);

    const redraw = useCallback(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        const { width, height } = canvas;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        const scale = width / 1000;
        strokesRef.current.forEach(stroke => {
            const points = stroke.points || [];
            if (!points.length) return;
            ctx.strokeStyle = stroke.color;
            ctx.fillStyle = stroke.color;
            ctx.lineWidth = Math.max(1, stroke.size * scale * (stroke.color === ERASER ? 3 : 1));
            if (points.length === 1) {
                ctx.beginPath();
                ctx.arc(points[0][0] * width, points[0][1] * height, ctx.lineWidth / 2, 0, Math.PI * 2);
                ctx.fill();
                return;
            }
            ctx.beginPath();
            ctx.moveTo(points[0][0] * width, points[0][1] * height);
            for (let index = 1; index < points.length; index += 1) {
                ctx.lineTo(points[index][0] * width, points[index][1] * height);
            }
            ctx.stroke();
        });
    }, []);

    // Keep the canvas sharp at its on-screen size (16:9 board).
    useEffect(() => {
        const resize = () => {
            const wrap = wrapRef.current;
            const canvas = canvasRef.current;
            if (!wrap || !canvas) return;
            const ratio = window.devicePixelRatio || 1;
            const maxWidth = wrap.clientWidth;
            const maxHeight = wrap.clientHeight;
            const width = Math.max(200, Math.min(maxWidth, (maxHeight * 16) / 9));
            const height = (width * 9) / 16;
            canvas.style.width = `${width}px`;
            canvas.style.height = `${height}px`;
            canvas.width = Math.round(width * ratio);
            canvas.height = Math.round(height * ratio);
            redraw();
        };
        resize();
        const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
        observer?.observe(wrapRef.current);
        window.addEventListener("resize", resize);
        return () => {
            observer?.disconnect();
            window.removeEventListener("resize", resize);
        };
    }, [redraw]);

    // Strokes from everyone else.
    useEffect(() => {
        if (!socket) return undefined;
        const onBoard = data => {
            if (data?.callId !== callId) return;
            if (data.type === "sync") {
                strokesRef.current = (data.strokes || []).map(stroke => ({ ...stroke, points: [...stroke.points] }));
            } else if (data.type === "clear") {
                strokesRef.current = [];
            } else if (data.type === "remove") {
                strokesRef.current = strokesRef.current.filter(stroke => !(stroke.id === data.id && stroke.user === data.user));
            } else if (data.type === "stroke" && data.stroke) {
                if (String(data.stroke.user) === String(currentUserId)) return; // I already drew it.
                const existing = strokesRef.current.find(stroke => stroke.id === data.stroke.id && stroke.user === data.stroke.user);
                if (existing) existing.points.push(...data.stroke.points);
                else strokesRef.current.push({ ...data.stroke, points: [...data.stroke.points] });
            }
            redraw();
            setVersion(value => value + 1);
        };
        socket.on("meeting:board", onBoard);
        return () => socket.off("meeting:board", onBoard);
    }, [socket, callId, currentUserId, redraw]);

    const flush = useCallback(() => {
        sendTimerRef.current = null;
        const stroke = drawingRef.current;
        const points = pendingRef.current;
        if (!stroke || !points.length) return;
        pendingRef.current = [];
        socket?.emit("meeting:board-stroke", { callId, stroke: { id: stroke.id, color: stroke.color, size: stroke.size, points } });
    }, [socket, callId]);

    const pointOf = event => {
        const rect = canvasRef.current.getBoundingClientRect();
        const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
        const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
        return [Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000];
    };

    const onPointerDown = event => {
        event.preventDefault();
        canvasRef.current.setPointerCapture?.(event.pointerId);
        const point = pointOf(event);
        const stroke = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, user: String(currentUserId), color, size, points: [point] };
        drawingRef.current = stroke;
        strokesRef.current.push(stroke);
        pendingRef.current = [point];
        redraw();
        if (!sendTimerRef.current) sendTimerRef.current = window.setTimeout(flush, SEND_EVERY_MS);
    };

    const onPointerMove = event => {
        const stroke = drawingRef.current;
        if (!stroke) return;
        const point = pointOf(event);
        const last = stroke.points[stroke.points.length - 1];
        if (last && Math.abs(last[0] - point[0]) < 0.001 && Math.abs(last[1] - point[1]) < 0.001) return;
        stroke.points.push(point);
        pendingRef.current.push(point);
        redraw();
        if (!sendTimerRef.current) sendTimerRef.current = window.setTimeout(flush, SEND_EVERY_MS);
    };

    const onPointerUp = () => {
        if (!drawingRef.current) return;
        window.clearTimeout(sendTimerRef.current);
        flush();
        drawingRef.current = null;
    };

    const undo = () => {
        const index = [...strokesRef.current].reverse().findIndex(stroke => String(stroke.user) === String(currentUserId));
        if (index === -1) return;
        strokesRef.current.splice(strokesRef.current.length - 1 - index, 1);
        redraw();
        socket?.emit("meeting:board-undo", { callId });
    };

    return (
        <div className="meet-board" role="region" aria-label="Whiteboard">
            <div className="meet-board-toolbar">
                {COLORS.map(item => (
                    <button
                        key={item}
                        type="button"
                        className={color === item ? "meet-board-color active" : "meet-board-color"}
                        style={{ background: item }}
                        onClick={() => setColor(item)}
                        aria-label={`Colour ${item}`}
                    />
                ))}
                <button type="button" className={color === ERASER ? "meet-board-tool active" : "meet-board-tool"} onClick={() => setColor(ERASER)} title="Eraser">
                    <Eraser size={16} />
                </button>
                <span className="meet-board-sep" />
                {SIZES.map(item => (
                    <button key={item.value} type="button" className={size === item.value ? "meet-board-tool active" : "meet-board-tool"} onClick={() => setSize(item.value)}>
                        {item.label}
                    </button>
                ))}
                <span className="meet-board-sep" />
                <button type="button" className="meet-board-tool" onClick={undo} title="Undo my last line"><Undo2 size={16} /></button>
                {isHost && (
                    <button type="button" className="meet-board-tool" onClick={() => socket?.emit("meeting:board-clear", { callId })} title="Clear the board for everyone">
                        <Trash2 size={16} />
                    </button>
                )}
                {isHost && (
                    <button type="button" className="meet-board-tool close" onClick={onClose} title="Close the whiteboard for everyone">
                        <X size={16} /> Close
                    </button>
                )}
            </div>
            <div className="meet-board-canvas-wrap" ref={wrapRef}>
                <canvas
                    ref={canvasRef}
                    className="meet-board-canvas"
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerUp}
                    onPointerLeave={onPointerUp}
                />
            </div>
        </div>
    );
}
