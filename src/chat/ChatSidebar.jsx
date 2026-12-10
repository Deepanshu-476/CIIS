import React, { useEffect, useMemo, useState } from "react";
import { ArrowLeft, BellOff, Camera, Check, Edit, Lock, Search, SlidersHorizontal, Users, X } from "lucide-react";
import { API_URL_IMG } from "../config";
import { resolveAvatarUrl } from "./messageUtils";
import { taskEventText } from "./taskEventText";
import { describeCallMessage, isCallMessage } from "./callMessage";
import ImageAdjustModal from "./ImageAdjustModal";

const ChatSidebar = ({  
    groups,
    users,
    onlineUsers,
    unreadCounts,
    selectedUser,
    setSelectedUser,
    currentUserId,
    companyUsers = [],
    onCreateGroup,
    loadError = false,      
    onRetry,
    className = "",
    presenceReady = false,
    isUserOnlineNow,
    isUserOnBreak,
}) => {
    const [searchTerm, setSearchTerm] = useState("");
    const [newChatUserId, setNewChatUserId] = useState("");
    const [showNewChat, setShowNewChat] = useState(false);
    const [showCreateGroup, setShowCreateGroup] = useState(false);
    const [groupStep, setGroupStep] = useState("members");
    const [groupSearch, setGroupSearch] = useState("");
    const [groupName, setGroupName] = useState("");
    const [groupAvatar, setGroupAvatar] = useState(null);
    const [groupAvatarPreview, setGroupAvatarPreview] = useState("");
    const [adjustingAvatarFile, setAdjustingAvatarFile] = useState(null);
    const [selectedGroupMemberIds, setSelectedGroupMemberIds] = useState([]);
    const [groupError, setGroupError] = useState("");
    const [activeFilter, setActiveFilter] = useState("all");

    const getAvatarSrc = (avatar) => resolveAvatarUrl(avatar);

    const getLastMessageText = item => {
        const message = item?.lastMessage;
        if (!message) return item?.isGroup ? "Group chat" : (item?.companyRole || "Direct message");
        if (message.deletedForEveryone) return "This message was deleted";
        if (isCallMessage(message)) return describeCallMessage(message, currentUserId).text;
        if (message.messageType === "system" && message.systemEvent?.type === "disappearing_messages_changed") {
            const actorId = message.systemEvent.actor?._id || message.systemEvent.actor || message.sender?._id || message.sender;
            const actor = String(actorId || "") === String(currentUserId || "")
                ? "You"
                : message.systemEvent.actor?.name || message.sender?.name || "A participant";
            const mode = message.systemEvent.mode;
            if (mode === "off") return `${actor} turned off disappearing messages`;
            const duration = mode === "24h" ? "24 hours" : mode === "7d" ? "7 days" : "90 days";
            return `${actor} enabled disappearing messages · ${duration}`;
        }
        if (message.text) {
            const rawText = taskEventText(message);
            const disappearingNoticeMatch = rawText.match(/^\[\[ciis-system-disappearing:([^\]]+)\]\]$/);
            if (disappearingNoticeMatch) {
                try {
                    const notice = JSON.parse(decodeURIComponent(disappearingNoticeMatch[1]));
                    const actor = String(notice.actorId || "") === String(currentUserId || "")
                        ? "You"
                        : notice.actorName || "A participant";
                    if (notice.mode === "off") return `${actor} turned off disappearing messages`;
                    const duration = notice.mode === "24h" ? "24 hours" : notice.mode === "7d" ? "7 days" : "90 days";
                    return `${actor} enabled disappearing messages · ${duration}`;
                } catch {
                    return "Disappearing messages updated";
                }
            }

            const visibleText = rawText
                .replace(/^\[\[ciis-reply:[^\]]+\]\]/, "")
                .replace(/\[\[ciis-expire:\d+\]\]/g, "")
                .trim();
            if (visibleText) return visibleText;
        }
        if (message.file || message.mediaUrl || message.fileUrl || message.attachmentUrl) return "Attachment";
        return "New message";
    };

    const getItemId = item => (
        item?._id ||
        item?.id ||
        item?.userId ||
        item?.user?._id ||
        item?.user?.id || 
        ""
    ).toString();

    const getMemberId = member => {
        if (!member) return "";
        if (typeof member === "object") {
            return (member._id || member.id || member.userId || member.user?._id || member.user?.id || "").toString();
        }

        return member.toString();
    };

    const isIdOnline = id => {
        const value = (id || "").toString();
        return Boolean(value && onlineUsers.some(userId => userId?.toString() === value));
    };

    const isUserOnline = user => {
        if (typeof isUserOnlineNow === "function") {
            return isUserOnlineNow(user);
        }
        const userId = getItemId(user);
        if (!userId) return false;
        if (presenceReady) return isIdOnline(userId);
        return Boolean(user?.isOnline) || isIdOnline(userId);
    };

    // A colleague on a break is still online; the badge just says why they may not reply.
    const onBreak = user => (typeof isUserOnBreak === "function" ? Boolean(isUserOnBreak(user)) : false);

    const getLastMessageTime = item => {
        const dateValue = item?.lastMessage?.createdAt || item?.conversation?.updatedAt || item?.updatedAt;
        if (!dateValue) return "";

        const date = new Date(dateValue);
        if (Number.isNaN(date.getTime())) return "";

        const today = new Date();
        const yesterday = new Date();
        yesterday.setDate(today.getDate() - 1);

        if (date.toDateString() === today.toDateString()) {
            return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        }

        if (date.toDateString() === yesterday.toDateString()) return "Yesterday";

        return date.toLocaleDateString([], { month: "short", day: "numeric" });
    };

    const getGroupName = (group) => {
        if (!group) return "";
        return group.name || group.groupName || group.group_name || group.title || "Unnamed Group";
    };

    const getGroupMemberCount = (group) => {
        if (!group) return 0;
        const members = group.members || group.users || group.memberIds || group.membersIds;
        if (Array.isArray(members)) return members.length;
        return group.memberCount || group.count || 0;
    };

    const getGroupOnlineCount = (group) => {
        const members = group?.members || group?.users || group?.memberIds || group?.membersIds;
        if (!Array.isArray(members)) return 0;

        return members.filter(member => {
            const memberId = getMemberId(member);
            return memberId && memberId !== currentUserId && isIdOnline(memberId);
        }).length;
    };

    const getBadgeCount = (item) => {
        const conversationId = item?.conversation?._id?.toString();
        const itemId = (item?._id || item?.id || "").toString();

        if (conversationId && Object.prototype.hasOwnProperty.call(unreadCounts, conversationId)) {
            return Number(unreadCounts[conversationId]) || 0;
        }

        if (itemId && Object.prototype.hasOwnProperty.call(unreadCounts, itemId)) {
            return Number(unreadCounts[itemId]) || 0;
        }

        return Number(item?.unreadCount) || 0;
    };

    const isConversationMuted = item => Boolean(
        item?.notificationPreference?.muted
        || item?.conversation?.notificationPreference?.muted
    );

    const hasStartedConversation = item => Boolean(
        item?.lastMessage ||
        item?.conversation?.lastMessage
    );

    const isClientGroup = item => {
        const title = item?.name || item?.groupName;
        return Boolean(
            item?.clientId ||
            item?.groupKind === "client" ||
            item?.conversation?.clientId ||
            (typeof title === "string" && title.includes("(Client)"))
        );
    };

    const filteredGroups = useMemo(() => {
        const query = searchTerm.trim().toLowerCase();
        return (groups || []).filter(group => {
            const isClient = isClientGroup(group);
            if (activeFilter === "clients" && !isClient) return false;
            if (activeFilter === "groups" && isClient) return false;
            if (activeFilter === "unread" && getBadgeCount(group) <= 0) return false;
            if (activeFilter === "favourites" && !(group.isFavourite || group.isFavorite || group.favorite)) return false;
            return ["all", "clients", "groups", "unread", "favourites"].includes(activeFilter) && [
                getGroupName(group),
                getLastMessageText(group),
            ].some(value => !query || String(value || "").toLowerCase().includes(query));
        });
    }, [groups, searchTerm, activeFilter, unreadCounts]);

    const filteredUsers = useMemo(() => {
        const query = searchTerm.trim().toLowerCase();
        return (users || []).filter(user => {
            if (!hasStartedConversation(user)) return false;
            if (activeFilter === "clients" || activeFilter === "groups") return false;
            if (activeFilter === "unread" && getBadgeCount(user) <= 0) return false;
            if (activeFilter === "favourites" && !(user.isFavourite || user.isFavorite || user.favorite)) return false;
            return [
                user.name,
                user.email,
                user.companyRole,
                getLastMessageText(user),
            ].some(value => !query || String(value || "").toLowerCase().includes(query));
        });
    }, [users, searchTerm, activeFilter, unreadCounts]);

    // One list, newest activity first (same as the header Messenger "All" tab), so group /
    // project / client updates are not pushed below every direct chat.
    const getActivityTime = item => {
        const value = item?.lastMessage?.createdAt || item?.conversation?.lastMessage?.createdAt || item?.conversation?.updatedAt || item?.updatedAt || 0;
        const time = new Date(value).getTime();
        return Number.isFinite(time) ? time : 0;
    };

    const mergedItems = useMemo(() => (
        [
            ...filteredUsers.map(item => ({ type: "user", item })),
            ...filteredGroups.map(item => ({ type: "group", item })),
        ].sort((first, second) => getActivityTime(second.item) - getActivityTime(first.item))
    ), [filteredUsers, filteredGroups]);

    const sortedCompanyUsers = useMemo(() => (
        [...companyUsers].sort((first, second) => (
            String(first?.name || "").localeCompare(String(second?.name || ""))
        ))
        
    ), [companyUsers]);
    const selectableCompanyUsers = useMemo(() => (
        sortedCompanyUsers.filter(user => getItemId(user) !== currentUserId)
    ), [sortedCompanyUsers, currentUserId]);

    const filteredNewChatUsers = useMemo(() => {
        const query = newChatUserId.trim().toLowerCase();
        return selectableCompanyUsers.filter(user => [
            user.name,
            user.email,
            user.phone,
            getItemId(user),
        ].some(value => !query || String(value || "").toLowerCase().includes(query)));
    }, [selectableCompanyUsers, newChatUserId]);

    const filteredGroupUsers = useMemo(() => {
        const query = groupSearch.trim().toLowerCase();
        return selectableCompanyUsers.filter(user => [
            user.name,
            user.email,
            user.phone,
            getItemId(user),
        ].some(value => !query || String(value || "").toLowerCase().includes(query)));
    }, [selectableCompanyUsers, groupSearch]);

    const selectedGroupUsers = useMemo(() => (
        selectableCompanyUsers.filter(user => selectedGroupMemberIds.includes(getItemId(user)))
    ), [selectableCompanyUsers, selectedGroupMemberIds]);

    const conversationStats = useMemo(() => {
        const startedUsers = (users || []).filter(hasStartedConversation);
        const allGroups = groups || [];
        const clientGroups = allGroups.filter(isClientGroup);
        const regularGroups = allGroups.filter(g => !isClientGroup(g));
        const allItems = [...startedUsers, ...allGroups];

        return {
            all: allItems.length,
            clients: clientGroups.length,
            groups: regularGroups.length,
            unread: allItems.filter(item => getBadgeCount(item) > 0).length,
            favourites: allItems.filter(item => item.isFavourite || item.isFavorite || item.favorite).length,
        };
    }, [users, groups, unreadCounts]);

    const toggleGroupMember = user => {
        const userId = getItemId(user);
        if (!userId) return;
        setSelectedGroupMemberIds(prev => (
            prev.includes(userId)
                ? prev.filter(id => id !== userId)
                : [...prev, userId]
        ));
    };

    const closeGroupPanel = () => {
        setShowCreateGroup(false);
        setGroupStep("members");
        setGroupSearch("");
        setGroupName("");
        setGroupAvatar(null);
        setGroupAvatarPreview("");
        setAdjustingAvatarFile(null);
        setSelectedGroupMemberIds([]);
        setGroupError("");
    };

    const handleGroupAvatarChange = event => {
        const file = event.target.files?.[0] || null;
        event.target.value = "";
        if (!file) return;
        setAdjustingAvatarFile(file);
    };

    const handleAdjustAvatarConfirm = (croppedFile, previewUrl) => {
        setGroupAvatar(croppedFile);
        setGroupAvatarPreview(previewUrl);
        setAdjustingAvatarFile(null);
    };

    const handleAdjustAvatarCancel = () => {
        setAdjustingAvatarFile(null);
    };

    const openNewChatPanel = () => {
        closeGroupPanel();
        setShowNewChat(true);
    };

    useEffect(() => {
        const handleOpenNewChat = () => openNewChatPanel();
        window.addEventListener("chat:open-new-chat", handleOpenNewChat);
        return () => window.removeEventListener("chat:open-new-chat", handleOpenNewChat);
    }, []);

    const closeNewChatPanel = () => {
        setShowNewChat(false);
        setNewChatUserId("");
    };

    const openGroupPanel = () => {
        closeNewChatPanel();
        setShowCreateGroup(true);
    };

    const startNewChat = user => {
        const typedId = newChatUserId.trim();
        const selectedChatUser = user || selectableCompanyUsers.find(item => getItemId(item) === typedId);
        if (!selectedChatUser && !typedId) return;

        setSelectedUser(selectedChatUser || { _id: typedId, name: typedId });
        closeNewChatPanel();
    };

    const createGroup = async () => {
        const name = groupName.trim();
        const members = selectedGroupMemberIds;

        if (!name) {
            setGroupError("Group name required");
            return;
        }

        if (members.length === 0) {
            setGroupError("Add at least one user ID");
            return;
        }

        try {
            setGroupError("");
            await onCreateGroup?.({ name, members, avatar: groupAvatar });
            closeGroupPanel();
        } catch (error) {
            setGroupError(error?.response?.data?.error || error?.response?.data?.message || "Group create failed");
        }
    };

    return (
        <aside className={`chat-sidebar ${showCreateGroup || showNewChat ? "group-panel-open" : ""} ${className}`.trim()}>
            <section className="chat-sidebar-card conversations-card">
                <div className="sidebar-top">
                    <div>
                        <div className="sidebar-title">Chats</div>
                        <div className="sidebar-subtitle">{activeFilter === "clients" ? `${conversationStats.clients} clients` : `${conversationStats.all} conversations`}</div>
                    </div>
                    <div className="sidebar-actions">
                        <button className="sidebar-icon" title="New chat" type="button" onClick={openNewChatPanel}>
                            <Edit size={18} />
                        </button>
                        <button className="sidebar-icon" title="Create group" type="button" onClick={openGroupPanel}>
                            <Users size={18} />
                        </button>
                        <button className="sidebar-icon" title="Show unread" type="button" onClick={() => setActiveFilter(prev => prev === "unread" ? "all" : "unread")}>
                            <SlidersHorizontal size={18} />
                        </button>
                    </div>
                </div>

                <div className="chat-search-wrap">
                    <Search className="chat-search-icon" size={17} />
                    <input
                        type="text"
                        className="chat-search"
                        placeholder="Search conversations"
                        value={searchTerm}
                        onChange={event => setSearchTerm(event.target.value)}
                    />
                </div>
                <div className="chat-filter-tabs">
                    <button type="button" onMouseDown={e => e.preventDefault()} className={activeFilter === "all" ? "active" : ""} onClick={() => setActiveFilter("all")}>All <span>{conversationStats.all}</span></button>
                    <button type="button" onMouseDown={e => e.preventDefault()} className={activeFilter === "clients" ? "active" : ""} onClick={() => setActiveFilter("clients")}>Clients <span>{conversationStats.clients}</span></button>
                    <button type="button" onMouseDown={e => e.preventDefault()} className={activeFilter === "groups" ? "active" : ""} onClick={() => setActiveFilter("groups")}>Groups <span>{conversationStats.groups}</span></button>
                    <button type="button" onMouseDown={e => e.preventDefault()} className={activeFilter === "unread" ? "active" : ""} onClick={() => setActiveFilter("unread")}>Unread <span>{conversationStats.unread}</span></button>
                    {(conversationStats.favourites > 0 || activeFilter === "favourites") && (
                        <button type="button" onMouseDown={e => e.preventDefault()} className={activeFilter === "favourites" ? "active" : ""} onClick={() => setActiveFilter("favourites")}>Fav <span>{conversationStats.favourites}</span></button>
                    )}
                </div>

                <div className="chat-list-heading">
                    <span>Recent</span>
                </div>
                <div className="chat-sidebar-list">
                    {loadError && <div role="alert" style={{ padding: 12, color: "#b42318" }}>
                        Some chats could not load. <button type="button" onClick={onRetry}>Retry</button>
                    </div>}
                    {mergedItems.map(({ type, item }) => type === "user" ? ((user) => (
                        <div
                            key={user._id}
                            className={
                                selectedUser?._id === user._id
                                    ? "chat-user active"
                                    : "chat-user"
                            }
                            onClick={() => setSelectedUser(user)}
                        >
                            <div className="chat-user-avatar">
                                {(() => {
                                    const avatarSrc = getAvatarSrc(user);
                                    return (
                                        <>
                                            {avatarSrc ? (
                                                <img
                                                    src={avatarSrc}
                                                    alt={user.name || "User"}
                                                    onError={(e) => {
                                                        e.currentTarget.style.display = "none";
                                                        if (e.currentTarget.nextSibling) {
                                                            e.currentTarget.nextSibling.style.display = "inline";
                                                        }
                                                    }}
                                                />
                                            ) : null}
                                            <span style={{ display: avatarSrc ? "none" : "inline" }}>
                                                {user.name?.charAt(0).toUpperCase() || "U"}
                                            </span>
                                        </>
                                    );
                                })()}
                            </div>

                            <div className="chat-user-body">
                                <div className="chat-user-row">
                                    <div className="chat-user-name">
                                        {user.name}
                                    </div>
                                    <span className="chat-user-time">{getLastMessageTime(user)}</span>
                                    {isConversationMuted(user) && (
                                        <span className="chat-user-muted" title="Notifications muted" aria-label="Notifications muted">
                                            <BellOff size={13} />
                                        </span>
                                    )}

                                    {getBadgeCount(user) > 0 && (
                                        <div className="chat-user-badge">
                                            {getBadgeCount(user)}
                                        </div>
                                    )}
                                </div>

                                <div className="chat-user-department">
                                    {user.companyRole || user.department || ""}
                                </div>
                                <div className="chat-user-role">
                                    <span className={
                                        onBreak(user)
                                            ? "status-dot on-break"
                                            : isUserOnline(user)
                                                ? "status-dot"
                                                : "status-dot offline"
                                    } />
                                    <span className="role-text">
                                        {onBreak(user)
                                            ? "On break"
                                            : isUserOnline(user) ? "Online" : "Offline"} - {getLastMessageText(user)}
                                    </span>
                                </div>
                            </div>
                        </div>
                    ))(item) : ((group) => {
                        const groupId = (group._id || group.id || "").toString();
                        const isSelected = (selectedUser?._id || selectedUser?.id || "").toString() === groupId;
                        const avatarSrc = getAvatarSrc(group.groupImage || group.profileImage || group.avatar || group.image);
                        const isClient = isClientGroup(group);
                        const rawName = getGroupName(group).replace(/\s*\((?:Client|Project)\)$/i, "");
                        const groupInitial = (rawName || "C").charAt(0).toUpperCase();

                        return (
                            <div
                                key={groupId}
                                className={isSelected ? "chat-user active" : "chat-user"}
                                onClick={() => setSelectedUser({ ...group, isGroup: true })}
                            >
                                <div className="chat-user-avatar">
                                    {avatarSrc ? (
                                        <img
                                            src={avatarSrc}
                                            alt={rawName}
                                            onError={(e) => {
                                                e.currentTarget.style.display = "none";
                                                if (e.currentTarget.nextSibling) {
                                                    e.currentTarget.nextSibling.style.display = "inline";
                                                }
                                            }}
                                        />
                                    ) : null}
                                    <span style={{ display: avatarSrc ? "none" : "inline" }}>
                                        {groupInitial}
                                    </span>
                                </div>

                                <div className="chat-user-body">
                                    <div className="chat-user-row">
                                        <div className="chat-user-name">
                                            {rawName}
                                            {isClient && (
                                                <span className="chat-pill-client">Client</span>
                                            )}
                                            {!isClient && Boolean(group.projectId || group.groupKind === "project") && (
                                                <span className="chat-pill-project">Project</span>
                                            )}
                                        </div>
                                        <span className="chat-user-time">{getLastMessageTime(group)}</span>
                                        {isConversationMuted(group) && (
                                            <span className="chat-user-muted" title="Notifications muted" aria-label="Notifications muted">
                                                <BellOff size={13} />
                                            </span>
                                        )}
                                        {getBadgeCount(group) > 0 && (
                                            <div className="chat-user-badge">
                                                {getBadgeCount(group)}
                                            </div>
                                        )}
                                    </div>
                                    <div className="chat-user-department">
                                        {group.department || (isClient ? "Client conversation" : "Group conversation")}
                                    </div>
                                    <div className="chat-user-role">
                                        <span className={getGroupOnlineCount(group) > 0 ? "status-dot" : "status-dot offline"} />
                                        <span className="chat-last-message">
                                            {getGroupOnlineCount(group) > 0
                                                ? `${getGroupOnlineCount(group)} online`
                                                : "Offline"}
                                            {" - "}
                                            {getLastMessageText(group)}
                                        </span>
                                        {getGroupMemberCount(group) > 0 && (
                                            <span className="chat-member-count">{getGroupMemberCount(group)} members</span>
                                        )}
                                    </div>
                                </div>
                            </div>
                        );
                    })(item))}

                    {mergedItems.length === 0 && (
                        <div className="chat-sidebar-empty">No conversations found</div>
                    )}
                </div>

                <div className="chat-encryption-note">
                    <Lock size={13} />
                    <span>Messages are <strong>encrypted in transit and at rest</strong></span>
                </div>
            </section>

            {showNewChat && (
                <section className="chat-group-slide-panel chat-new-slide-panel">
                    <div className="chat-group-slide-head">
                        <button type="button" onClick={closeNewChatPanel} title="Back">
                            <X size={20} />
                        </button>
                        <div>
                            <strong>New chat</strong>
                            <small>Select contact or paste user ID</small>
                        </div>
                    </div>

                    <div className="chat-group-search">
                        <Search size={17} />
                        <input
                            value={newChatUserId}
                            onChange={event => setNewChatUserId(event.target.value)}
                            placeholder="Search name or user ID"
                            autoFocus
                        />
                    </div>

                    <div className="chat-group-user-list">
                        {filteredNewChatUsers.map(user => {
                            const userId = getItemId(user);
                            return (
                                <button
                                    type="button"
                                    key={userId}
                                    className="chat-group-user"
                                    onClick={() => startNewChat(user)}
                                >
                                    <span className="chat-user-avatar">
                                        {(() => {
                                            const avatarSrc = getAvatarSrc(user);
                                            return (
                                                <>
                                                    {avatarSrc ? (
                                                        <img
                                                            src={avatarSrc}
                                                            alt={user.name || "User"}
                                                            onError={(e) => {
                                                                e.currentTarget.style.display = "none";
                                                                if (e.currentTarget.nextSibling) {
                                                                    e.currentTarget.nextSibling.style.display = "inline";
                                                                }
                                                            }}
                                                        />
                                                    ) : null}
                                                    <span style={{ display: avatarSrc ? "none" : "inline" }}>
                                                        {user.name?.charAt(0).toUpperCase() || "U"}
                                                    </span>
                                                </>
                                            );
                                        })()}
                                    </span>
                                    <span>
                                        <strong>{user.name || user.email || userId}</strong>
                                        <small>{user.companyRole || user.email || userId}</small>
                                    </span>
                                </button>
                            );
                        })}

                        {filteredNewChatUsers.length === 0 && (
                            <div className="chat-sidebar-empty">No user found</div>
                        )}
                    </div>

                    <button
                        type="button"
                        className="chat-group-next"
                        onClick={() => startNewChat()}
                        disabled={!newChatUserId.trim()}
                    >
                        Start
                    </button>
                </section>
            )}

            {showCreateGroup && (
                <section className="chat-group-slide-panel">
                    <div className="chat-group-slide-head">
                        <button type="button" onClick={groupStep === "details" ? () => setGroupStep("members") : closeGroupPanel} title="Back">
                            {groupStep === "details" ? <ArrowLeft size={20} /> : <X size={20} />}
                        </button>
                        <div>
                            <strong>{groupStep === "details" ? "New group" : "Add group members"}</strong>
                            <small>{selectedGroupMemberIds.length ? `${selectedGroupMemberIds.length} selected` : "Select contacts"}</small>
                        </div>
                    </div>

                    {groupStep === "members" ? (
                        <>
                            <div className="chat-group-search">
                                <Search size={17} />
                                <input
                                    value={groupSearch}
                                    onChange={event => setGroupSearch(event.target.value)}
                                    placeholder="Search name or user ID"
                                />
                            </div>

                            {selectedGroupUsers.length > 0 && (
                                <div className="chat-selected-members">
                                    {selectedGroupUsers.map(user => (
                                        <button type="button" key={getItemId(user)} onClick={() => toggleGroupMember(user)}>
                                            {(() => {
                                                const avatarSrc = getAvatarSrc(user);
                                                return avatarSrc ? (
                                                    <span style={{ width: 18, height: 18, borderRadius: "50%", overflow: "hidden", display: "inline-flex", flexShrink: 0 }}>
                                                        <img
                                                                    src={avatarSrc}
                                                            alt=""
                                                            style={{ width: "100%", height: "100%", objectFit: "cover" }}
                                                            onError={(e) => { e.currentTarget.parentElement.style.display = "none"; }}
                                                        />
                                                    </span>
                                                ) : (
                                                    <span>{user.name?.charAt(0).toUpperCase() || "U"}</span>
                                                );
                                            })()}
                                            {user.name || user.email || getItemId(user)}
                                            <X size={12} />
                                        </button>
                                    ))}
                                </div>
                            )}

                            <div className="chat-group-user-list">
                                {filteredGroupUsers.map(user => {
                                    const userId = getItemId(user);
                                    const isSelected = selectedGroupMemberIds.includes(userId);
                                    return (
                                        <button
                                            type="button"
                                            key={userId}
                                            className={isSelected ? "chat-group-user selected" : "chat-group-user"}
                                            onClick={() => toggleGroupMember(user)}
                                        >
                                            <span className="chat-user-avatar">
                                                {(() => {
                                                    const avatarSrc = getAvatarSrc(user);
                                                    return (
                                                        <>
                                                            {avatarSrc ? (
                                                                <img
                                                                    src={avatarSrc}
                                                                    alt={user.name || "User"}
                                                                    onError={(e) => {
                                                                        e.currentTarget.style.display = "none";
                                                                        if (e.currentTarget.nextSibling) {
                                                                            e.currentTarget.nextSibling.style.display = "inline";
                                                                        }
                                                                    }}
                                                                />
                                                            ) : null}
                                                            <span style={{ display: avatarSrc ? "none" : "inline" }}>
                                                                {user.name?.charAt(0).toUpperCase() || "U"}
                                                            </span>
                                                        </>
                                                    );
                                                })()}
                                            </span>
                                            <span>
                                                <strong>{user.name || user.email || userId}</strong>
                                                <small>{user.companyRole || user.email || userId}</small>
                                            </span>
                                            {isSelected && <span className="chat-group-check"><Check size={14} /></span>}
                                        </button>
                                    );
                                })}
                            </div>

                            <button
                                type="button"
                                className="chat-group-next"
                                onClick={() => setGroupStep("details")}
                                disabled={selectedGroupMemberIds.length === 0}
                            >
                                Next
                            </button>
                        </>
                    ) : (
                        <div className="chat-group-details">
                            <div className="chat-group-avatar-wrap">
                                <label className="chat-group-avatar-preview" title={groupAvatarPreview ? "Change group picture" : "Add group picture"}>
                                    {groupAvatarPreview ? (
                                        <img src={groupAvatarPreview} alt="Group preview" />
                                    ) : (
                                        <>
                                            <Users size={30} />
                                            <span><Camera size={13} /></span>
                                        </>
                                    )}
                                    <input type="file" accept="image/*" onChange={handleGroupAvatarChange} />
                                </label>
                                {groupAvatarPreview && (
                                    <button
                                        type="button"
                                        className="chat-group-avatar-remove"
                                        onClick={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            setGroupAvatar(null);
                                            setGroupAvatarPreview("");
                                        }}
                                        title="Remove picture"
                                    >
                                        <X size={13} />
                                    </button>
                                )}
                            </div>
                            <input
                                type="text"
                                value={groupName}
                                onChange={event => setGroupName(event.target.value)}
                                placeholder="Group name"
                                autoFocus
                            />
                            <small>{selectedGroupMemberIds.length} members selected</small>
                            {groupError && <small className="chat-form-error">{groupError}</small>}
                            <button
                                type="button"
                                onClick={createGroup}
                                disabled={!groupName.trim() || selectedGroupMemberIds.length === 0}
                            >
                                Create Channel
                            </button>
                        </div>
                    )}
                </section>
            )}

            {adjustingAvatarFile && (
                <ImageAdjustModal
                    imageFile={adjustingAvatarFile}
                    onConfirm={handleAdjustAvatarConfirm}
                    onCancel={handleAdjustAvatarCancel}
                    title="Adjust group picture"
                />
            )}

        </aside>
    );
};

export default ChatSidebar;
