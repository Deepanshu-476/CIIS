import React, { useEffect, useMemo, useState } from "react";
import { Shuffle, X } from "lucide-react";

const shuffle = list => {
    const copy = [...list];
    for (let index = copy.length - 1; index > 0; index -= 1) {
        const other = Math.floor(Math.random() * (index + 1));
        [copy[index], copy[other]] = [copy[other], copy[index]];
    }
    return copy;
};

// Host splits the meeting into smaller rooms, can visit them and bring everyone back.
export default function MeetingBreakoutPanel({ breakout, people = [], myUserId, onStart, onMove, onEnd, onClose }) {
    const active = Boolean(breakout?.active);
    const [roomCount, setRoomCount] = useState(2);
    const [assignments, setAssignments] = useState({});
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    // People to split: everyone in the meeting except me (the host stays in the main room).
    const others = useMemo(() => people.filter(person => String(person.userId) !== String(myUserId)), [people, myUserId]);

    const autoAssign = count => {
        const next = {};
        shuffle(others).forEach((person, index) => { next[person.userId] = `r${(index % count) + 1}`; });
        setAssignments(next);
    };

    useEffect(() => {
        if (!active) autoAssign(roomCount);
        // Re-split when the room count or the people change.
    }, [roomCount, others.length, active]);

    const start = async () => {
        const rooms = Array.from({ length: roomCount }, (_, index) => ({
            name: `Room ${index + 1}`,
            members: others.filter(person => assignments[person.userId] === `r${index + 1}`).map(person => person.userId),
        }));
        setBusy(true);
        const res = await onStart(rooms);
        setBusy(false);
        setError(res?.success === false ? res.message || "Could not open the rooms." : "");
    };

    const myRoomId = (breakout?.rooms || []).find(room => room.members.includes(String(myUserId)))?.id || "";
    const nameOf = userId => people.find(person => String(person.userId) === String(userId))?.name || "Participant";
    const inMain = active ? people.filter(person => !(breakout.rooms || []).some(room => room.members.includes(String(person.userId)))) : [];

    return (
        <div className="meet-side-panel" role="dialog" aria-label="Breakout rooms">
            <div className="meet-side-header">
                <strong>Breakout rooms</strong>
                <button type="button" onClick={onClose} aria-label="Close breakout rooms"><X size={16} /></button>
            </div>
            <div className="meet-host-body">
                {!active ? (
                    <>
                        <section>
                            <h4>Set up rooms</h4>
                            {others.length === 0 ? (
                                <div className="meet-empty">Nobody else is in the meeting yet.</div>
                            ) : (
                                <>
                                    <div className="meet-breakout-count">
                                        <label className="meet-field">
                                            <span>Number of rooms</span>
                                            <select value={roomCount} onChange={event => setRoomCount(Number(event.target.value))}>
                                                {Array.from({ length: Math.max(1, Math.min(10, others.length)) }, (_, index) => index + 1).map(count => (
                                                    <option key={count} value={count}>{count}</option>
                                                ))}
                                            </select>
                                        </label>
                                        <button type="button" className="meet-btn deny" onClick={() => autoAssign(roomCount)} title="Mix people again">
                                            <Shuffle size={14} /> Shuffle
                                        </button>
                                    </div>
                                    {others.map(person => (
                                        <div key={person.userId} className="meet-waiting-row">
                                            <span className="meet-avatar">{(person.name || "U").charAt(0).toUpperCase()}</span>
                                            <span className="meet-waiting-name">{person.name}</span>
                                            <select
                                                className="meet-room-select"
                                                value={assignments[person.userId] || ""}
                                                onChange={event => setAssignments(prev => ({ ...prev, [person.userId]: event.target.value }))}
                                                aria-label={`Room for ${person.name}`}
                                            >
                                                <option value="">Main room</option>
                                                {Array.from({ length: roomCount }, (_, index) => (
                                                    <option key={index} value={`r${index + 1}`}>Room {index + 1}</option>
                                                ))}
                                            </select>
                                        </div>
                                    ))}
                                </>
                            )}
                        </section>
                        {error && <div className="meet-form-error">{error}</div>}
                        <button type="button" className="meet-primary-btn" disabled={busy || !others.length} onClick={start}>
                            {busy ? "Opening..." : "Open rooms"}
                        </button>
                    </>
                ) : (
                    <>
                        <section>
                            <h4>Main room ({inMain.length})</h4>
                            {inMain.map(person => (
                                <div key={person.userId} className="meet-room-person">{person.name}{String(person.userId) === String(myUserId) ? " (you)" : ""}</div>
                            ))}
                            {myRoomId && (
                                <button type="button" className="meet-btn deny" onClick={() => onMove(myUserId, "")}>Go back to main room</button>
                            )}
                        </section>
                        {(breakout.rooms || []).map(room => (
                            <section key={room.id} className={room.id === myRoomId ? "meet-room-card mine" : "meet-room-card"}>
                                <div className="meet-room-head">
                                    <h4>{room.name} ({room.members.length})</h4>
                                    {room.id !== myRoomId && (
                                        <button type="button" className="meet-btn admit" onClick={() => onMove(myUserId, room.id)}>Join</button>
                                    )}
                                </div>
                                {room.members.length === 0 ? (
                                    <div className="meet-empty">Empty</div>
                                ) : room.members.map(userId => (
                                    <div key={userId} className="meet-room-person">
                                        <span>{nameOf(userId)}{String(userId) === String(myUserId) ? " (you)" : ""}</span>
                                        {String(userId) !== String(myUserId) && (
                                            <select
                                                className="meet-room-select"
                                                value={room.id}
                                                onChange={event => onMove(userId, event.target.value)}
                                                aria-label={`Move ${nameOf(userId)}`}
                                            >
                                                <option value="">Main room</option>
                                                {(breakout.rooms || []).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                                            </select>
                                        )}
                                    </div>
                                ))}
                            </section>
                        ))}
                        <button type="button" className="meet-end-all" onClick={onEnd}>Close rooms and bring everyone back</button>
                    </>
                )}
            </div>
        </div>
    );
}
