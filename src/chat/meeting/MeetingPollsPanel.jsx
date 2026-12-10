import React, { useState } from "react";
import { Plus, Trash2, X } from "lucide-react";

// Polls: hosts ask, everyone votes, results update live.
export default function MeetingPollsPanel({ polls = [], isHost, onCreate, onVote, onEnd, onClose }) {
    const [creating, setCreating] = useState(false);
    const [question, setQuestion] = useState("");
    const [options, setOptions] = useState(["", ""]);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");

    const resetForm = () => {
        setCreating(false);
        setQuestion("");
        setOptions(["", ""]);
        setError("");
    };

    const submit = async event => {
        event.preventDefault();
        const cleanOptions = options.map(option => option.trim()).filter(Boolean);
        if (!question.trim() || cleanOptions.length < 2) {
            setError("Write a question and at least 2 options.");
            return;
        }
        setSaving(true);
        const res = await onCreate({ question: question.trim(), options: cleanOptions });
        setSaving(false);
        if (res?.success === false) {
            setError(res.message || "Could not start the poll.");
            return;
        }
        resetForm();
    };

    const ordered = [...polls].reverse();

    return (
        <div className="meet-side-panel" role="dialog" aria-label="Polls">
            <div className="meet-side-header">
                <strong>Polls</strong>
                <button type="button" onClick={onClose} aria-label="Close polls"><X size={16} /></button>
            </div>
            <div className="meet-host-body meet-polls-body">
                {isHost && !creating && (
                    <button type="button" className="meet-primary-btn" onClick={() => setCreating(true)}>
                        <Plus size={16} /> Start a poll
                    </button>
                )}
                {isHost && creating && (
                    <form className="meet-poll-form" onSubmit={submit}>
                        <label className="meet-field">
                            <span>Question</span>
                            <input value={question} onChange={event => setQuestion(event.target.value)} maxLength={300} placeholder="Ask a question" autoFocus />
                        </label>
                        {options.map((option, index) => (
                            <div key={index} className="meet-poll-option-input">
                                <input
                                    value={option}
                                    onChange={event => setOptions(prev => prev.map((item, at) => (at === index ? event.target.value : item)))}
                                    maxLength={150}
                                    placeholder={`Option ${index + 1}`}
                                    aria-label={`Option ${index + 1}`}
                                />
                                {options.length > 2 && (
                                    <button type="button" onClick={() => setOptions(prev => prev.filter((_, at) => at !== index))} aria-label="Remove option">
                                        <Trash2 size={14} />
                                    </button>
                                )}
                            </div>
                        ))}
                        {options.length < 8 && (
                            <button type="button" className="meet-link-btn" onClick={() => setOptions(prev => [...prev, ""])}>+ Add option</button>
                        )}
                        {error && <div className="meet-form-error">{error}</div>}
                        <div className="meet-form-actions">
                            <button type="button" className="meet-btn deny" onClick={resetForm}>Cancel</button>
                            <button type="submit" className="meet-btn admit" disabled={saving}>{saving ? "Starting..." : "Launch"}</button>
                        </div>
                    </form>
                )}
                {ordered.length === 0 && !creating && (
                    <div className="meet-empty">{isHost ? "Ask the room a quick question. Everyone votes and you see the results live." : "No polls yet. When the host starts one it shows up here."}</div>
                )}
                {ordered.map(poll => {
                    const voted = poll.myVote !== null && poll.myVote !== undefined;
                    const showResults = voted || !poll.open || isHost;
                    return (
                        <div key={poll.id} className={poll.open ? "meet-poll" : "meet-poll closed"}>
                            <div className="meet-poll-head">
                                <strong>{poll.question}</strong>
                                <span>{poll.open ? "Live" : "Ended"} · {poll.total} {poll.total === 1 ? "vote" : "votes"}</span>
                            </div>
                            {poll.options.map((option, index) => {
                                const percent = poll.total ? Math.round((option.count / poll.total) * 100) : 0;
                                const mine = poll.myVote === index;
                                return (
                                    <button
                                        key={index}
                                        type="button"
                                        className={mine ? "meet-poll-option mine" : "meet-poll-option"}
                                        disabled={!poll.open}
                                        onClick={() => onVote(poll.id, index)}
                                        title={option.voters?.length ? option.voters.join(", ") : undefined}
                                    >
                                        {showResults && <span className="meet-poll-bar" style={{ width: `${percent}%` }} />}
                                        <span className="meet-poll-label">{mine ? "✓ " : ""}{option.text}</span>
                                        {showResults && <span className="meet-poll-count">{percent}%</span>}
                                    </button>
                                );
                            })}
                            {isHost && poll.options.some(option => option.voters?.length) && (
                                <div className="meet-poll-voters">
                                    {poll.options.map((option, index) => option.voters?.length ? (
                                        <div key={index}><b>{option.text}:</b> {option.voters.join(", ")}</div>
                                    ) : null)}
                                </div>
                            )}
                            {isHost && poll.open && (
                                <button type="button" className="meet-link-btn" onClick={() => onEnd(poll.id)}>End poll</button>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
