// Google Noto emoji everywhere in CIIS Meet (reactions, chat, Q&A, picker), so every phone and
// computer shows the same emoji instead of its own system style.
// Pictures: one sprite sheet per size in /public/meet-emoji (from the MIT-licensed
// emoji-datasource-google set). Reactions try Google's animated Noto emoji first (CC BY 4.0,
// fonts.gstatic.com) and fall back to the sprite.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { EMOJI_CATEGORIES, EMOJI_ROWS } from "./emojiData";

const BASE = `${(import.meta.env?.BASE_URL || "/").replace(/\/?$/, "/")}meet-emoji/`;
const SHEETS = {
    32: { url: `${BASE}noto-32.webp`, cell: 34, total: 2108 },
    64: { url: `${BASE}noto-64.webp`, cell: 66, total: 4092 },
};
const ANIMATED_BASE = "https://fonts.gstatic.com/s/e/notoemoji/latest/";
export const SKIN_TONE_CODES = ["1f3fb", "1f3fc", "1f3fd", "1f3fe", "1f3ff"];

const keyOf = emoji => [...String(emoji)].map(char => char.codePointAt(0).toString(16)).filter(code => code !== "fe0f").join("-");
const charOf = unified => String.fromCodePoint(...unified.split("-").map(hex => parseInt(hex, 16)));

// codepoints (without FE0F) -> { x, y, row }
let lookup = null;
const getLookup = () => {
    if (lookup) return lookup;
    lookup = new Map();
    EMOJI_ROWS.forEach(row => {
        const [unified, x, y, , , tones] = row;
        const base = unified.split("-").filter(code => code !== "fe0f").join("-");
        lookup.set(base, { x, y, row });
        if (tones) {
            tones.forEach(([tx, ty], index) => {
                const parts = base.split("-");
                const toned = [parts[0], SKIN_TONE_CODES[index], ...parts.slice(1)].join("-");
                lookup.set(toned, { x: tx, y: ty, row });
            });
        }
    });
    return lookup;
};
export const findEmoji = emoji => getLookup().get(keyOf(emoji)) || null;

// Adds a skin tone (index 1-5, 0 = none) to an emoji that supports it.
export const withTone = (emoji, tone) => {
    if (!tone) return emoji;
    const found = findEmoji(emoji);
    if (!found?.row?.[5]) return emoji;
    const chars = [...emoji].filter(char => char !== "️");
    return [chars[0], String.fromCodePoint(parseInt(SKIN_TONE_CODES[tone - 1], 16)), ...chars.slice(1)].join("");
};

export const EmojiSprite = ({ emoji, size = 22, className = "", title }) => {
    const found = findEmoji(emoji);
    if (!found) return <span className={`noto-fallback ${className}`} style={{ fontSize: size * 0.85 }}>{emoji}</span>;
    const sheet = size <= 32 ? SHEETS[32] : SHEETS[64];
    const inner = sheet.cell - 2;
    const scale = size / inner;
    return (
        <span
            role="img"
            aria-label={emoji}
            title={title}
            className={`noto-emoji ${className}`}
            style={{
                width: size,
                height: size,
                backgroundImage: `url(${sheet.url})`,
                backgroundSize: `${sheet.total * scale}px ${sheet.total * scale}px`,
                backgroundPosition: `${-(found.x * sheet.cell + 1) * scale}px ${-(found.y * sheet.cell + 1) * scale}px`,
            }}
        />
    );
};

// Reactions: Google's animated emoji when it loads, the still Noto picture otherwise.
export const AnimatedEmoji = ({ emoji, size = 40 }) => {
    const [failed, setFailed] = useState(false);
    useEffect(() => setFailed(false), [emoji]);
    if (failed) return <EmojiSprite emoji={emoji} size={size} />;
    return (
        <img
            className="noto-animated"
            src={`${ANIMATED_BASE}${keyOf(emoji).replace(/-/g, "_")}/512.webp`}
            alt={emoji}
            width={size}
            height={size}
            draggable={false}
            onError={() => setFailed(true)}
        />
    );
};

const segmenter = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
const EMOJI_HINT = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{1F1E6}-\u{1F1FF}\u{3030}\u{303D}\u{3297}\u{3299}\u{00A9}\u{00AE}\u{203C}\u{2049}\u{2122}\u{2139}\u{2194}-\u{21AA}\u{231A}-\u{23FF}\u{24C2}\u{25AA}-\u{25FE}\u{FE0F}]/u;

// Text with every emoji drawn as a Noto emoji.
export const renderEmojiText = (text, size = 20) => {
    const value = String(text ?? "");
    if (!EMOJI_HINT.test(value)) return value;
    const parts = segmenter ? [...segmenter.segment(value)].map(item => item.segment) : [...value];
    const out = [];
    let buffer = "";
    parts.forEach((part, index) => {
        if (EMOJI_HINT.test(part) && findEmoji(part)) {
            if (buffer) out.push(buffer);
            buffer = "";
            out.push(<EmojiSprite key={`e${index}`} emoji={part} size={size} className="noto-inline" />);
        } else {
            buffer += part;
        }
    });
    if (buffer) out.push(buffer);
    return out;
};

const CATEGORY_ICONS = ["😀", "👋", "🐶", "🍔", "✈️", "⚽", "💡", "❤️", "🏁"];
const RECENT_KEY = "ciis-meet-recent-emoji";
const readRecent = () => {
    try { return JSON.parse(window.localStorage.getItem(RECENT_KEY) || "[]").slice(0, 24); } catch (_) { return []; }
};

// Full emoji picker: search, categories, recently used, skin tone.
export const EmojiPicker = ({ onPick, tone = 0, onToneChange, onClose, title = "Emoji" }) => {
    const [query, setQuery] = useState("");
    const [category, setCategory] = useState(-1);
    const [recent, setRecent] = useState(readRecent);
    const listRef = useRef(null);
    const sections = useMemo(() => {
        const words = query.trim().toLowerCase();
        if (words) {
            return [{ title: "Search results", items: EMOJI_ROWS.filter(row => row[3].includes(words)).slice(0, 200).map(row => charOf(row[0])) }];
        }
        const groups = EMOJI_CATEGORIES.map((name, index) => ({
            title: name,
            index,
            items: EMOJI_ROWS.filter(row => row[4] === index).map(row => charOf(row[0])),
        }));
        return recent.length ? [{ title: "Recently used", index: -1, items: recent }, ...groups] : groups;
    }, [query, recent]);

    const pick = emoji => {
        const toned = withTone(emoji, tone);
        const next = [emoji, ...recent.filter(item => item !== emoji)].slice(0, 24);
        setRecent(next);
        try { window.localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch (_) { void 0; }
        onPick(toned);
    };

    const jump = index => {
        setCategory(index);
        setQuery("");
        window.requestAnimationFrame(() => {
            listRef.current?.querySelector(`[data-cat="${index}"]`)?.scrollIntoView({ block: "start" });
        });
    };

    return (
        <div className="noto-picker" role="dialog" aria-label={title} onClick={event => event.stopPropagation()}>
            <div className="noto-picker-top">
                <input
                    value={query}
                    onChange={event => setQuery(event.target.value)}
                    placeholder="Search emoji"
                    aria-label="Search emoji"
                    autoFocus
                />
                {onToneChange && (
                    <div className="noto-tones" role="radiogroup" aria-label="Skin tone">
                        {[0, 1, 2, 3, 4, 5].map(value => (
                            <button
                                key={value}
                                type="button"
                                role="radio"
                                aria-checked={tone === value}
                                className={tone === value ? "active" : ""}
                                onClick={() => onToneChange(value)}
                                title="Skin tone"
                            >
                                <EmojiSprite emoji={withTone("👋", value)} size={20} />
                            </button>
                        ))}
                    </div>
                )}
                {onClose && <button type="button" className="noto-close" onClick={onClose} aria-label="Close emoji">✕</button>}
            </div>
            {!query && (
                <div className="noto-tabs">
                    {CATEGORY_ICONS.map((icon, index) => (
                        <button key={index} type="button" className={category === index ? "active" : ""} onClick={() => jump(index)} title={EMOJI_CATEGORIES[index]}>
                            <EmojiSprite emoji={icon} size={20} />
                        </button>
                    ))}
                </div>
            )}
            <div className="noto-list" ref={listRef}>
                {sections.map(section => (
                    <div key={section.title} data-cat={section.index}>
                        <div className="noto-section">{section.title}</div>
                        <div className="noto-grid">
                            {section.items.map(emoji => (
                                <button key={emoji} type="button" onClick={() => pick(emoji)} aria-label={emoji} title={emoji}>
                                    <EmojiSprite emoji={withTone(emoji, tone)} size={28} />
                                </button>
                            ))}
                        </div>
                    </div>
                ))}
                {sections.every(section => !section.items.length) && <div className="noto-empty">No emoji found</div>}
            </div>
        </div>
    );
};
