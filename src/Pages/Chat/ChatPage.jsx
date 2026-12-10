import { accountStorage } from '../../utils/authSession';
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import "./chat.css";
import ChatSidebar from "../../chat/ChatSidebar";
import ChatBox from "../../chat/ChatBox";
import StatusPanel from "./StatusPanel";
import { resolveAvatarUrl } from "../../chat/messageUtils";
import {
  changeMyPassword,
  createCompanyGroup,
  createGroupConversation,
  deleteCompanyGroup,
  getCompanyGroups,
  getCompanyUsers,
  getCallHistory,
  getConversations,
  getMyProfile,
  getNotificationPreferences,
  updateMyProfile,
  updateCompanyGroup,
  updateNotificationPreferences,
  getStatuses,
  createStatus,
  markStatusViewed,
  deleteStatus as deleteStatusRequest,
} from "../../services/chatService";
import { useSocket } from "../../context/SocketContext";
import { useCall } from "../../context/CallContext";
import ImageAdjustModal from "../../chat/ImageAdjustModal";
import {
  ArrowLeft,
  Camera,
  Check,
  MessageCircle,
  MoreVertical,
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Plus,
  Search,
  Settings,
  Shield,
  TimerReset,
  Users,
  Video,
  Bell,
  Keyboard,
  Lock,
  Monitor,
  UserCircle,
  KeyRound,
  X,
} from "lucide-react";

const getEntityId = value => {
  if (!value) return "";
  if (typeof value === "object") {
    return (value._id || value.id || value.userId || value.user?._id || value.user?.id || "").toString();
  }
  return value.toString();
};

const normalizeOnlineUserIds = value => {
  const source = Array.isArray(value)
    ? value
    : Array.isArray(value?.users)
      ? value.users
      : Array.isArray(value?.onlineUsers)
        ? value.onlineUsers
        : Array.isArray(value?.data)
          ? value.data
          : [];

  return source.map(getEntityId).filter(Boolean);
};

const isTruthyOnline = value => (
  value === true ||
  value === 1 ||
  String(value || "").toLowerCase() === "true" ||
  String(value || "").toLowerCase() === "online"
);

const getDisplayName = item => (
  item?.isGroup
    ? item.name || item.groupName || item.group_name || item.title || "Channel"
    : item?.name || item?.email || item?.phone || "User"
);

const getItemId = item => (
  item?._id || item?.id || item?.userId || item?.user?._id || item?.user?.id || ""
).toString();

const getCallTime = value => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const getCallLabel = call => {
  return `${call.label}${call.durationLabel ? ` · ${call.durationLabel}` : ""}`;
};

const ChatChannelsPanel = ({
  groups,
  setSelectedUser,
  onOpenChats,
  companyUsers = [],
  onCreateGroup,
  currentUserId,
}) => {
  const [searchTerm, setSearchTerm] = useState("");
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [groupStep, setGroupStep] = useState("members");
  const [groupSearch, setGroupSearch] = useState("");
  const [groupName, setGroupName] = useState("");
  const [groupAvatar, setGroupAvatar] = useState(null);
  const [groupAvatarPreview, setGroupAvatarPreview] = useState("");
  const [adjustingAvatarFile, setAdjustingAvatarFile] = useState(null);
  const [selectedGroupMemberIds, setSelectedGroupMemberIds] = useState([]);
  const [groupError, setGroupError] = useState("");

  const sortedCompanyUsers = React.useMemo(() => (
    [...companyUsers].sort((first, second) => (
      String(first?.name || "").localeCompare(String(second?.name || ""))
    ))
  ), [companyUsers]);

  const selectableCompanyUsers = React.useMemo(() => (
    sortedCompanyUsers.filter(user => getItemId(user) !== currentUserId)
  ), [sortedCompanyUsers, currentUserId]);

  const filteredGroupUsers = React.useMemo(() => {
    const query = groupSearch.trim().toLowerCase();
    return selectableCompanyUsers.filter(user => [
      user.name,
      user.email,
      user.phone,
      getItemId(user),
    ].some(value => !query || String(value || "").toLowerCase().includes(query)));
  }, [selectableCompanyUsers, groupSearch]);

  const selectedGroupUsers = React.useMemo(() => (
    selectableCompanyUsers.filter(user => selectedGroupMemberIds.includes(getItemId(user)))
  ), [selectableCompanyUsers, selectedGroupMemberIds]);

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

  const handleCreateNewChannel = async () => {
    const name = groupName.trim();
    const members = selectedGroupMemberIds;

    if (!name) {
      setGroupError("Channel name required");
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
      setGroupError(error?.response?.data?.error || error?.response?.data?.message || "Channel create failed");
    }
  };

  const filteredChannels = (groups || []).filter(item => {
    const query = searchTerm.trim().toLowerCase();
    if (!query) return true;
    return getDisplayName(item).toLowerCase().includes(query);
  });

  return (
    <aside className={`chat-sidebar chat-view-panel ${showCreateGroup ? "group-panel-open" : ""}`.trim()}>
      <section className="chat-sidebar-card conversations-card">
        <div className="sidebar-top">
          <div>
            <div className="sidebar-title">Channels</div>
            <div className="sidebar-subtitle">
              {`${groups.length} channel conversation${groups.length === 1 ? "" : "s"}`}
            </div>
          </div>
          <button
            className="sidebar-icon"
            type="button"
            title="Create channel"
            onClick={() => setShowCreateGroup(true)}
          >
            <Plus size={17} />
          </button>
        </div>

        <div className="chat-search-wrap" style={{ margin: "0 12px 10px" }}>
          <Search className="chat-search-icon" size={17} />
          <input
            type="text"
            className="chat-search"
            placeholder="Search channels"
            value={searchTerm}
            onChange={event => setSearchTerm(event.target.value)}
          />
        </div>

        <div className="chat-status-list">
          {filteredChannels.map(item => (
            <button
              className="chat-status-card"
              type="button"
              key={getItemId(item)}
              onClick={() => {
                setSelectedUser(item);
                onOpenChats();
              }}
            >
              <span className="chat-status-avatar viewed">
                {getDisplayName(item).charAt(0).toUpperCase()}
              </span>
              <span>
                <strong>{getDisplayName(item)}</strong>
                <small>Channel conversation</small>
              </span>
            </button>
          ))}
          {filteredChannels.length === 0 && (
            <div className="chat-sidebar-empty">
              {searchTerm.trim() ? "No channels found" : "No channel conversations"}
            </div>
          )}
        </div>
      </section>

      {showCreateGroup && (
        <section className="chat-group-slide-panel">
          <div className="chat-group-slide-head">
            <button
              type="button"
              onClick={groupStep === "details" ? () => setGroupStep("members") : closeGroupPanel}
              title="Back"
            >
              {groupStep === "details" ? <ArrowLeft size={20} /> : <X size={20} />}
            </button>
            <div>
              <strong>{groupStep === "details" ? "New channel" : "Add channel members"}</strong>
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
                  {selectedGroupUsers.map(user => {
                    const avatarSrc = resolveAvatarUrl(user);
                    return (
                      <button type="button" key={getItemId(user)} onClick={() => toggleGroupMember(user)}>
                        {avatarSrc ? (
                          <span style={{ width: 18, height: 18, borderRadius: "50%", overflow: "hidden", display: "inline-flex", flexShrink: 0 }}>
                            <img
                              src={avatarSrc}
                              alt=""
                              style={{ width: "100%", height: "100%", objectFit: "cover" }}
                              onError={e => { e.currentTarget.parentElement.style.display = "none"; }}
                            />
                          </span>
                        ) : (
                          <span>{user.name?.charAt(0).toUpperCase() || "U"}</span>
                        )}
                        {user.name || user.email || getItemId(user)}
                        <X size={12} />
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="chat-group-user-list">
                {filteredGroupUsers.map(user => {
                  const userId = getItemId(user);
                  const isSelected = selectedGroupMemberIds.includes(userId);
                  const avatarSrc = resolveAvatarUrl(user);
                  return (
                    <button
                      type="button"
                      key={userId}
                      className={isSelected ? "chat-group-user selected" : "chat-group-user"}
                      onClick={() => toggleGroupMember(user)}
                    >
                      <span className="chat-user-avatar">
                        {avatarSrc ? (
                          <img
                            src={avatarSrc}
                            alt={user.name || "User"}
                            onError={e => {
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
                      </span>
                      <span>
                        <strong>{user.name || user.email || userId}</strong>
                        <small>{user.companyRole || user.email || userId}</small>
                      </span>
                      {isSelected && <span className="chat-group-check"><Check size={14} /></span>}
                    </button>
                  );
                })}
                {filteredGroupUsers.length === 0 && (
                  <div className="chat-sidebar-empty">No user found</div>
                )}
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
                <label className="chat-group-avatar-preview" title={groupAvatarPreview ? "Change channel picture" : "Add channel picture"}>
                  {groupAvatarPreview ? (
                    <img src={groupAvatarPreview} alt="Channel preview" />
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
                placeholder="Channel name"
                autoFocus
              />
              <small>{selectedGroupMemberIds.length} members selected</small>
              {groupError && <small className="chat-form-error">{groupError}</small>}
              <button
                type="button"
                onClick={handleCreateNewChannel}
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
          title="Adjust channel picture"
        />
      )}
    </aside>
  );
};

const ChatCallsPanel = ({
  calls,
  selectedCallId,
  setSelectedCallId,
  refreshCallHistory,
  loading,
  error,
}) => {
  const [searchTerm, setSearchTerm] = useState("");

  const query = searchTerm.trim().toLowerCase();
  const filteredCalls = calls.filter(call => {
    if (!query) return true;
    return [
      call.title,
      call.peerUser?.name,
      call.peerUser?.phone,
      call.peerUserId,
      getCallLabel(call),
    ].some(value => String(value || "").toLowerCase().includes(query));
  });

  return (
    <aside className="chat-sidebar chat-view-panel chat-calls-panel">
      <section className="chat-sidebar-card conversations-card">
        <div className="sidebar-top">
          <div>
            <div className="sidebar-title">Calls</div>
            <div className="sidebar-subtitle">{calls.length ? `${calls.length} calls in history` : "No recent calls"}</div>
          </div>
          <button className="sidebar-icon" type="button" title="Start call" onClick={() => setSelectedCallId("")}>
            <PhoneCall size={17} />
          </button>
        </div>

        <div className="chat-call-search">
          <Search size={17} />
          <input
            value={searchTerm}
            onChange={event => setSearchTerm(event.target.value)}
            placeholder="Search name or number"
          />
        </div>

        <div className="chat-call-section-row">
          <span>Recent</span>
          <button type="button" onClick={refreshCallHistory} disabled={loading}>Refresh</button>
        </div>

        <div className="chat-call-list">
          {error && <div className="chat-sidebar-empty">{error}</div>}
          {filteredCalls.map(call => {
            const callTime = getCallTime(call.startedAt || call.updatedAt);
            const isMissed = call.direction === "incoming" && call.viewerStatus === "missed";
            const icon = isMissed
              ? <PhoneMissed size={14} />
              : call.direction === "incoming"
                ? <PhoneIncoming size={14} />
                : <PhoneOutgoing size={14} />;

            return (
            <button
              type="button"
              key={call.callId}
              className={selectedCallId === call.callId ? "chat-call-item active" : "chat-call-item"}
              onClick={() => setSelectedCallId(call.callId)}
            >
              <span className="chat-call-avatar">
                {(() => {
                  const avatarSrc = resolveAvatarUrl(call.peerUser);
                  return (
                    <>
                      {avatarSrc ? (
                        <img
                          src={avatarSrc}
                          alt=""
                          onError={(e) => {
                            e.currentTarget.style.display = "none";
                            if (e.currentTarget.nextSibling) e.currentTarget.nextSibling.style.display = "inline";
                          }}
                        />
                      ) : null}
                      <span style={{ display: avatarSrc ? "none" : "inline" }}>
                        {(call.title || call.peerUser?.name || "U").charAt(0).toUpperCase()}
                      </span>
                    </>
                  );
                })()}
              </span>
              <span className="chat-call-body">
                <strong>{call.title || "User"}</strong>
                <small className={isMissed ? "missed" : ""}>
                  {icon}
                  {getCallLabel(call)}
                </small>
              </span>
              <span className="chat-call-time">{callTime}</span>
              <span className="chat-call-type">{call.callType === "video" ? <Video size={15} /> : <Phone size={15} />}</span>
            </button>
            );
          })}
          {filteredCalls.length === 0 && !error && (
            <div className="chat-sidebar-empty">{loading ? "Loading calls…" : searchTerm.trim() ? "No matching calls" : "No calls yet"}</div>
          )}
        </div>
      </section>
    </aside>
  );
};

const ChatCallsDetail = ({ call, users, groups, startCall }) => {
  const target = call?.isGroupCall
    ? groups.find(group => getEntityId(group.conversation) === getEntityId(call.conversationId) && call.conversationId)
    : users.find(item => getItemId(item) === call?.peerUserId) || call?.peerUser;

  if (!call) {
    return (
      <section className="chat-empty chat-calls-detail">
        <div className="chat-call-action-grid">
          <button type="button">
            <span><Video size={20} /></span>
            <strong>Start call</strong>
          </button>
          <button type="button">
            <span><KeyRound size={20} /></span>
            <strong>New call link</strong>
          </button>
          <button type="button">
            <span><Phone size={20} /></span>
            <strong>Call a number</strong>
          </button>
          <button type="button">
            <span><TimerReset size={20} /></span>
            <strong>Schedule call</strong>
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="chat-empty chat-calls-detail">
      <div className="chat-call-detail-card">
        <span className={call.direction === "incoming" && call.viewerStatus === "missed" ? "chat-call-detail-icon missed" : "chat-call-detail-icon"}>
          {call.callType === "video" ? <Video size={28} /> : <Phone size={28} />}
        </span>
        <h2>{call.title || "User"}</h2>
        <p>{getCallLabel(call)}</p>
        <div className="chat-call-detail-grid">
          <span>Time</span><strong>{getCallTime(call.startedAt || call.updatedAt)}</strong>
          <span>Direction</span><strong>{call.direction === "incoming" ? "Incoming" : "Outgoing"}</strong>
          <span>Status</span><strong>{call.viewerStatus}</strong>
          <span>Duration</span><strong>{call.durationLabel || "-"}</strong>
          <span>Participants</span><strong>{call.participantCount || 1}</strong>
        </div>
        <div className="chat-call-detail-actions">
          <button type="button" disabled={!target} onClick={() => startCall("audio", target)}><Phone size={17} /> Voice call</button>
          <button type="button" disabled={!target} onClick={() => startCall("video", target)}><Video size={17} /> Video call</button>
        </div>
      </div>
    </section>
  );
};

const defaultChatSettings = {
  about: "Available",
  blockedContacts: [],
  privacy: { lastSeen: "everyone", profilePhoto: "everyone", readReceipts: true, groups: "everyone" },
  chats: { theme: "system", enterToSend: true, mediaAutoDownload: true, wallpaper: "" },
  videoVoice: { cameraEnabled: true, microphoneEnabled: true, speakerEnabled: true },
  general: { startWithSystem: false, keepLoggedIn: true, compactMode: true },
  keyboard: { enabled: true, sendMessage: "Enter", newLine: "Shift+Enter" },
};

const defaultNotificationPrefs = {
  push: true,
  web: true,
  email: false,
  channels: { taskAssigned: true, taskClient: true, leave: true, assets: true, projects: true, chats: true, attendance: true },
  quietHours: { start: "", end: "" },
};

const mergeChatSettings = value => ({
  ...defaultChatSettings,
  ...(value || {}),
  privacy: { ...defaultChatSettings.privacy, ...(value?.privacy || {}) },
  chats: { ...defaultChatSettings.chats, ...(value?.chats || {}) },
  videoVoice: { ...defaultChatSettings.videoVoice, ...(value?.videoVoice || {}) },
  general: { ...defaultChatSettings.general, ...(value?.general || {}) },
  keyboard: { ...defaultChatSettings.keyboard, ...(value?.keyboard || {}) },
  blockedContacts: Array.isArray(value?.blockedContacts) ? value.blockedContacts.map(getEntityId).filter(Boolean) : [],
});

const mergeNotificationPrefs = value => ({
  ...defaultNotificationPrefs,
  ...(value || {}),
  channels: { ...defaultNotificationPrefs.channels, ...(value?.channels || {}) },
  quietHours: { ...defaultNotificationPrefs.quietHours, ...(value?.quietHours || {}) },
});

const ChatSettingsPanel = ({ currentUser, users, onSettingsChange }) => {
  const [activeSection, setActiveSection] = useState("Profile");
  const [profileName, setProfileName] = useState(currentUser?.name || "");
  const [email, setEmail] = useState(currentUser?.email || "");
  const [phone, setPhone] = useState(currentUser?.phone || "");
  const [about, setAbout] = useState("Available");
  const [chatSettings, setChatSettings] = useState(defaultChatSettings);
  const [notificationPrefs, setNotificationPrefs] = useState(defaultNotificationPrefs);
  const [passwordForm, setPasswordForm] = useState({ currentPassword: "", newPassword: "" });
  const [searchTerm, setSearchTerm] = useState("");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);

  const blockedIds = chatSettings.blockedContacts || [];

  const settingsItems = [
    { icon: <Monitor size={18} />, title: "General", text: "Startup and close" },
    { icon: <UserCircle size={18} />, title: "Profile", text: "Name, about and profile details" },
    { icon: <KeyRound size={18} />, title: "Account", text: "Security notifications, account info" },
    { icon: <Lock size={18} />, title: "Privacy", text: "Blocked contacts, visibility" },
    { icon: <MessageCircle size={18} />, title: "Chats", text: "Theme, wallpaper, chat settings" },
    { icon: <Video size={18} />, title: "Video & voice", text: "Camera, microphone and speakers" },
    { icon: <Bell size={18} />, title: "Notifications", text: "Messages, channels and sounds" },
    { icon: <Keyboard size={18} />, title: "Keyboard shortcuts", text: "Quick actions" },
    { icon: <Shield size={18} />, title: "Blocked contacts", text: `${blockedIds.length} blocked` },
  ];

  useEffect(() => {
    let mounted = true;
    const loadSettings = async () => {
      try {
        const [profileResponse, notificationResponse] = await Promise.all([
          getMyProfile(),
          getNotificationPreferences().catch(() => null),
        ]);
        if (!mounted) return;

        const profile = profileResponse.data?.data?.user || profileResponse.data?.user || currentUser || {};
        const nextSettings = mergeChatSettings(profile.chatSettings);
        setProfileName(profile.name || currentUser?.name || "");
        setEmail(profile.email || currentUser?.email || "");
        setPhone(profile.phone || currentUser?.phone || "");
        setAbout(nextSettings.about || "Available");
        setChatSettings(nextSettings);
        onSettingsChange?.(nextSettings);
        setNotificationPrefs(mergeNotificationPrefs(notificationResponse?.data?.data || profile.notificationPreferences));
      } catch {
        if (!mounted) return;
        const nextSettings = mergeChatSettings(currentUser?.chatSettings);
        setProfileName(currentUser?.name || "");
        setEmail(currentUser?.email || "");
        setPhone(currentUser?.phone || "");
        setAbout(nextSettings.about || currentUser?.about || "Available");
        setChatSettings(nextSettings);
        onSettingsChange?.(nextSettings);
      }
    };

    loadSettings();
    return () => {
      mounted = false;
    };
  }, [currentUser]);

  const normalizePhone = value => String(value || "").replace(/\D/g, "");

  const saveUserSettings = async (nextSettings = chatSettings, message = "Settings saved") => {
    setSaving(true);
    setStatus("");
    try {
      const cleanSettings = {
        ...nextSettings,
        about,
        blockedContacts: nextSettings.blockedContacts || [],
      };
      const payload = {
        chatSettings: cleanSettings,
      };

      if (activeSection === "Profile") {
        const cleanPhone = normalizePhone(phone);
        if (phone && cleanPhone.length !== 10) {
          setStatus("Phone number must be 10 digits");
          setSaving(false);
          return;
        }

        payload.name = profileName.trim() || currentUser?.name;
        payload.email = email.trim();
        payload.phone = cleanPhone;
      }

      const response = await updateMyProfile(payload);
      const updatedUser = response.data?.data?.user || response.data?.user || payload;
      setChatSettings(mergeChatSettings(updatedUser.chatSettings || payload.chatSettings));
      onSettingsChange?.(mergeChatSettings(updatedUser.chatSettings || payload.chatSettings));
      try {
        const savedUser = JSON.parse(accountStorage.getItem("user") || "{}");
        accountStorage.setItem("user", JSON.stringify({
          ...savedUser,
          ...updatedUser,
          ...(payload.name ? { name: payload.name } : {}),
          ...(payload.email ? { email: payload.email } : {}),
          ...(payload.phone !== undefined ? { phone: payload.phone } : {}),
          about,
          chatSettings: updatedUser.chatSettings || payload.chatSettings,
        }));
      } catch {
        void 0;
      }
      setStatus(message);
    } catch (error) {
      setStatus(error?.response?.data?.message || error?.response?.data?.error || "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const saveNotificationPrefs = async nextPrefs => {
    setSaving(true);
    setStatus("");
    try {
      const response = await updateNotificationPreferences(nextPrefs);
      setNotificationPrefs(mergeNotificationPrefs(response.data?.data || nextPrefs));
      setStatus("Notification settings saved");
    } catch (error) {
      setStatus(error?.response?.data?.message || "Notification save failed");
    } finally {
      setSaving(false);
    }
  };

  const toggleBlocked = user => {
    const userId = getItemId(user);
    if (!userId) return;
    const nextBlocked = blockedIds.includes(userId)
      ? blockedIds.filter(id => id !== userId)
      : [...blockedIds, userId];
    const nextSettings = { ...chatSettings, blockedContacts: nextBlocked };
    setChatSettings(nextSettings);
    saveUserSettings(nextSettings, nextBlocked.includes(userId) ? "Contact blocked" : "Contact unblocked");
  };

  const updateChatSetting = (section, key, value) => {
    const nextSettings = {
      ...chatSettings,
      [section]: {
        ...(chatSettings[section] || {}),
        [key]: value,
      },
    };
    setChatSettings(nextSettings);
  };

  const savePassword = async () => {
    if (!passwordForm.currentPassword || !passwordForm.newPassword) {
      setStatus("Both password fields are required");
      return;
    }
    setSaving(true);
    setStatus("");
    try {
      await changeMyPassword(passwordForm);
      setPasswordForm({ currentPassword: "", newPassword: "" });
      setStatus("Password changed successfully");
    } catch (error) {
      setStatus(error?.response?.data?.message || error?.response?.data?.error || "Password change failed");
    } finally {
      setSaving(false);
    }
  };

  const filteredUsers = (users || []).filter(user => [
    user.name,
    user.email,
    getItemId(user),
  ].some(value => !searchTerm || String(value || "").toLowerCase().includes(searchTerm.toLowerCase())));

  const renderToggle = (checked, onChange) => (
    <button type="button" className="chat-setting-toggle" onClick={() => onChange(!checked)} aria-pressed={checked}>
      <i className={checked ? "active" : ""} />
    </button>
  );

  const renderSelect = (value, onChange, options) => (
    <select value={value} onChange={event => onChange(event.target.value)}>
      {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  );

  const renderSettingsDetail = () => {
    if (activeSection === "Profile") {
      return (
        <div className="chat-settings-form">
          <input value={profileName} onChange={event => setProfileName(event.target.value)} placeholder="Your name" />
          <input value={email} onChange={event => setEmail(event.target.value)} placeholder="Email" />
          <input
            type="tel"
            maxLength={10}
            inputMode="numeric"
            pattern="[0-9]*"
            value={phone}
            onKeyDown={event => {
              if (
                !/[0-9]/.test(event.key) &&
                !['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'Tab', 'Enter', 'Home', 'End'].includes(event.key) &&
                !event.ctrlKey && !event.metaKey
              ) {
                event.preventDefault();
              }
            }}
            onChange={event => setPhone(event.target.value.replace(/\D/g, '').slice(0, 10))}
            placeholder="10-digit Phone"
          />
          <textarea value={about} onChange={event => setAbout(event.target.value)} placeholder="About" rows={3} />
          <button type="button" onClick={() => saveUserSettings()} disabled={saving}>Save profile</button>
        </div>
      );
    }

    if (activeSection === "Account") {
      return (
        <div className="chat-settings-form">
          <input type="password" value={passwordForm.currentPassword} onChange={event => setPasswordForm(prev => ({ ...prev, currentPassword: event.target.value }))} placeholder="Current password" />
          <input type="password" value={passwordForm.newPassword} onChange={event => setPasswordForm(prev => ({ ...prev, newPassword: event.target.value }))} placeholder="New password" />
          <button type="button" onClick={savePassword} disabled={saving}>Change password</button>
        </div>
      );
    }

    if (activeSection === "Privacy") {
      return (
        <div className="chat-settings-form">
          <label>Last seen {renderSelect(chatSettings.privacy.lastSeen, value => updateChatSetting("privacy", "lastSeen", value), [
            { value: "everyone", label: "Everyone" },
            { value: "contacts", label: "My contacts" },
            { value: "nobody", label: "Nobody" },
          ])}</label>
          <label>Profile photo {renderSelect(chatSettings.privacy.profilePhoto, value => updateChatSetting("privacy", "profilePhoto", value), [
            { value: "everyone", label: "Everyone" },
            { value: "contacts", label: "My contacts" },
            { value: "nobody", label: "Nobody" },
          ])}</label>
          <label>Channel invites {renderSelect(chatSettings.privacy.groups, value => updateChatSetting("privacy", "groups", value), [
            { value: "everyone", label: "Everyone" },
            { value: "contacts", label: "My contacts" },
          ])}</label>
          <label>Read receipts {renderToggle(chatSettings.privacy.readReceipts, value => updateChatSetting("privacy", "readReceipts", value))}</label>
          <button type="button" onClick={() => saveUserSettings()} disabled={saving}>Save privacy</button>
        </div>
      );
    }

    if (activeSection === "Chats") {
      return (
        <div className="chat-settings-form">
          <label>Theme {renderSelect(chatSettings.chats.theme, value => updateChatSetting("chats", "theme", value), [
            { value: "system", label: "System" },
            { value: "light", label: "Light" },
            { value: "dark", label: "Dark" },
          ])}</label>
          <input value={chatSettings.chats.wallpaper || ""} onChange={event => updateChatSetting("chats", "wallpaper", event.target.value)} placeholder="Wallpaper URL" />
          <label>Enter to send {renderToggle(chatSettings.chats.enterToSend, value => updateChatSetting("chats", "enterToSend", value))}</label>
          <label>Media auto download {renderToggle(chatSettings.chats.mediaAutoDownload, value => updateChatSetting("chats", "mediaAutoDownload", value))}</label>
          <button type="button" onClick={() => saveUserSettings()} disabled={saving}>Save chats</button>
        </div>
      );
    }

    if (activeSection === "Video & voice") {
      return (
        <div className="chat-settings-form">
          <label>Camera {renderToggle(chatSettings.videoVoice.cameraEnabled, value => updateChatSetting("videoVoice", "cameraEnabled", value))}</label>
          <label>Microphone {renderToggle(chatSettings.videoVoice.microphoneEnabled, value => updateChatSetting("videoVoice", "microphoneEnabled", value))}</label>
          <label>Speaker {renderToggle(chatSettings.videoVoice.speakerEnabled, value => updateChatSetting("videoVoice", "speakerEnabled", value))}</label>
          <button type="button" onClick={() => saveUserSettings()} disabled={saving}>Save video & voice</button>
        </div>
      );
    }

    if (activeSection === "Notifications") {
      const updateChannel = (key, value) => {
        const nextPrefs = {
          ...notificationPrefs,
          channels: { ...notificationPrefs.channels, [key]: value },
        };
        setNotificationPrefs(nextPrefs);
      };
      return (
        <div className="chat-settings-form">
          <label>Web notifications {renderToggle(notificationPrefs.web, value => setNotificationPrefs(prev => ({ ...prev, web: value })))}</label>
          <label>Push notifications {renderToggle(notificationPrefs.push, value => setNotificationPrefs(prev => ({ ...prev, push: value })))}</label>
          <label>Email notifications {renderToggle(notificationPrefs.email, value => setNotificationPrefs(prev => ({ ...prev, email: value })))}</label>
          <label>Chat messages {renderToggle(notificationPrefs.channels.chats, value => updateChannel("chats", value))}</label>
          <label>Tasks {renderToggle(notificationPrefs.channels.taskAssigned, value => updateChannel("taskAssigned", value))}</label>
          <label>Projects {renderToggle(notificationPrefs.channels.projects, value => updateChannel("projects", value))}</label>
          <input type="time" value={notificationPrefs.quietHours.start || ""} onChange={event => setNotificationPrefs(prev => ({ ...prev, quietHours: { ...prev.quietHours, start: event.target.value } }))} />
          <input type="time" value={notificationPrefs.quietHours.end || ""} onChange={event => setNotificationPrefs(prev => ({ ...prev, quietHours: { ...prev.quietHours, end: event.target.value } }))} />
          <button type="button" onClick={() => saveNotificationPrefs(notificationPrefs)} disabled={saving}>Save notifications</button>
        </div>
      );
    }

    if (activeSection === "General") {
      return (
        <div className="chat-settings-form">
          <label>Start with system {renderToggle(chatSettings.general.startWithSystem, value => updateChatSetting("general", "startWithSystem", value))}</label>
          <label>Keep logged in {renderToggle(chatSettings.general.keepLoggedIn, value => updateChatSetting("general", "keepLoggedIn", value))}</label>
          <label>Compact mode {renderToggle(chatSettings.general.compactMode, value => updateChatSetting("general", "compactMode", value))}</label>
          <button type="button" onClick={() => saveUserSettings()} disabled={saving}>Save general</button>
        </div>
      );
    }

    if (activeSection === "Keyboard shortcuts") {
      return (
        <div className="chat-settings-form">
          <label>Keyboard shortcuts {renderToggle(chatSettings.keyboard.enabled, value => updateChatSetting("keyboard", "enabled", value))}</label>
          <input value={chatSettings.keyboard.sendMessage} onChange={event => updateChatSetting("keyboard", "sendMessage", event.target.value)} placeholder="Send shortcut" />
          <input value={chatSettings.keyboard.newLine} onChange={event => updateChatSetting("keyboard", "newLine", event.target.value)} placeholder="New line shortcut" />
          <button type="button" onClick={() => saveUserSettings()} disabled={saving}>Save shortcuts</button>
        </div>
      );
    }

    return (
      <div className="chat-block-section">
        <div className="chat-group-search">
          <Search size={16} />
          <input value={searchTerm} onChange={event => setSearchTerm(event.target.value)} placeholder="Search contacts to block" />
        </div>
        <div className="chat-block-list">
          {filteredUsers.slice(0, 20).map(user => {
            const userId = getItemId(user);
            const blocked = blockedIds.includes(userId);
            return (
              <button type="button" key={userId} onClick={() => toggleBlocked(user)}>
                <span className="chat-settings-mini-avatar">
                  {(() => {
                    const avatarSrc = resolveAvatarUrl(user);
                    return (
                      <>
                        {avatarSrc ? (
                          <img
                            src={avatarSrc}
                            alt=""
                            onError={(e) => {
                              e.currentTarget.style.display = "none";
                              if (e.currentTarget.nextSibling) e.currentTarget.nextSibling.style.display = "inline";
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
                <span><strong>{user.name || user.email || userId}</strong><small>{blocked ? "Blocked" : "Allowed"}</small></span>
                <i className={blocked ? "active" : ""} />
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <aside className="chat-sidebar chat-settings-panel">
      <section className="chat-sidebar-card conversations-card">
        <div className="sidebar-top">
          <div>
            <div className="sidebar-title">Settings</div>
            <div className="sidebar-subtitle">Profile, privacy and chat controls</div>
          </div>
        </div>
        <div className="chat-settings-scroll">
          <div className="chat-settings-profile">
            <div className="chat-settings-avatar">
              {(() => {
                const avatarSrc = resolveAvatarUrl(currentUser);
                return (
                  <>
                    {avatarSrc ? (
                      <img
                        src={avatarSrc}
                        alt=""
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                          if (e.currentTarget.nextSibling) e.currentTarget.nextSibling.style.display = "inline";
                        }}
                      />
                    ) : null}
                    <span style={{ display: avatarSrc ? "none" : "inline" }}>
                      {profileName?.charAt(0).toUpperCase() || "U"}
                    </span>
                  </>
                );
              })()}
            </div>
            <strong>{profileName || "User"}</strong>
            <small>{about || "Available"}</small>
          </div>

          <div className="chat-settings-list">
            {settingsItems.map(item => (
              <button type="button" key={item.title} className={activeSection === item.title ? "active" : ""} onClick={() => setActiveSection(item.title)}>
                {item.icon}
                <span><strong>{item.title}</strong><small>{item.text}</small></span>
              </button>
            ))}
          </div>
        </div>
        <div className="chat-settings-active">
          <div className="chat-block-head">
            <Shield size={17} />
            <span><strong>{activeSection}</strong><small>{status || "Backend synced"}</small></span>
          </div>
          {renderSettingsDetail()}
        </div>
      </section>
    </aside>
  );
};

const ChatPage = () => {
  const location = useLocation();
  const openedNotification = useRef(null);
  const currentUser = JSON.parse(accountStorage.getItem("user")) || {};
  const [users, setUsers] = useState([]);
  const [selectedUser, setSelectedUser] = useState(null);
  const selectedUserRef = useRef(selectedUser);
  useEffect(() => {
    selectedUserRef.current = selectedUser;
  }, [selectedUser]);
  const [activeView, setActiveView] = useState("chats");
  const [selectedCallId, setSelectedCallId] = useState("");
  const [onlineUsers, setOnlineUsers] = useState([]);
  // Who stepped away for a break, so a colleague knows why nobody is answering.
  const [breakUsers, setBreakUsers] = useState({});
  const [presenceReady, setPresenceReady] = useState(false);
  const [unreadCounts, setUnreadCounts] = useState({});
  const [groups, setGroups] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [chatLoadErrors, setChatLoadErrors] = useState({});
  const [statuses, setStatuses] = useState([]);
  const [statusesLoading, setStatusesLoading] = useState(false);
  const [statusesError, setStatusesError] = useState("");
  const [effectiveChatSettings, setEffectiveChatSettings] = useState(() => mergeChatSettings(currentUser?.chatSettings));
  const [chatSidebarWidth, setChatSidebarWidth] = useState(() => {
    const savedWidth = Number(localStorage.getItem("chatSidebarWidth"));
    return Number.isFinite(savedWidth) ? Math.min(560, Math.max(300, savedWidth)) : 360;
  });

  const socketContext = useSocket();
  const { startCall } = useCall();
  const socket = socketContext?.socket;
  const isSocketConnected = socketContext?.isConnected;
  const currentUserId = (currentUser._id || currentUser.id || "").toString();
  const [callHistory, setCallHistory] = useState([]);
  const [callHistoryLoading, setCallHistoryLoading] = useState(false);
  const [callHistoryError, setCallHistoryError] = useState("");
  const callHistoryRequest = useRef(null);

  const loadCallHistory = useCallback(async () => {
    callHistoryRequest.current?.abort();
    const request = new AbortController();
    callHistoryRequest.current = request;
    setCallHistoryLoading(true);
    setCallHistoryError("");
    try {
      const { data } = await getCallHistory(request.signal);
      if (!request.signal.aborted) setCallHistory(data.calls || []);
    } catch {
      if (!request.signal.aborted) setCallHistoryError("Could not load call history");
    } finally {
      if (!request.signal.aborted) setCallHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeView !== "calls" || !currentUserId) return;
    loadCallHistory();
    socket?.on("call:history-updated", loadCallHistory);
    socket?.on("connect", loadCallHistory);
    window.addEventListener("focus", loadCallHistory);
    return () => {
      callHistoryRequest.current?.abort();
      socket?.off("call:history-updated", loadCallHistory);
      socket?.off("connect", loadCallHistory);
      window.removeEventListener("focus", loadCallHistory);
    };
  }, [activeView, currentUserId, loadCallHistory, socket]);

  const startSidebarResize = event => {
    if (event.button !== 0) return;
    event.preventDefault();

    const page = event.currentTarget.closest(".chat-page");
    const rail = page?.querySelector(".chat-app-rail");
    if (!page || !rail) return;

    const pageRect = page.getBoundingClientRect();
    const railWidth = rail.getBoundingClientRect().width;

    const handlePointerMove = moveEvent => {
      const nextWidth = moveEvent.clientX - pageRect.left - railWidth;
      const availableMaximum = Math.max(300, pageRect.width - railWidth - 420);
      const maximumWidth = Math.min(560, availableMaximum);
      setChatSidebarWidth(Math.min(maximumWidth, Math.max(300, Math.round(nextWidth))));
    };

    const stopResize = () => {
      document.body.classList.remove("chat-sidebar-resizing");
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", stopResize);
      window.removeEventListener("pointercancel", stopResize);
    };

    document.body.classList.add("chat-sidebar-resizing");
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", stopResize);
    window.addEventListener("pointercancel", stopResize);
  };

  useEffect(() => {
    localStorage.setItem("chatSidebarWidth", String(chatSidebarWidth));
  }, [chatSidebarWidth]);

  useEffect(() => {
    const keepSidebarWithinViewport = () => {
      const page = document.querySelector(".chat-page.view-chats");
      const rail = page?.querySelector(".chat-app-rail");
      if (!page || !rail || window.innerWidth <= 860) return;

      const availableMaximum = Math.max(
        300,
        page.getBoundingClientRect().width - rail.getBoundingClientRect().width - 420
      );
      setChatSidebarWidth(width => Math.min(width, Math.min(560, availableMaximum)));
    };

    keepSidebarWithinViewport();
    window.addEventListener("resize", keepSidebarWithinViewport);
    return () => window.removeEventListener("resize", keepSidebarWithinViewport);
  }, [activeView]);

  const findDirectConversation = user => conversations.find(conversation => {
    if (conversation.isGroup) return false;
    const memberIds = (conversation.members || []).map(member => (member?._id || member?.id || member).toString());
    return memberIds.includes((user._id || user.id).toString());
  });

  const findGroupConversation = group => conversations.find(conversation => (
    conversation.isGroup && (conversation.clientId || conversation.projectId || conversation.groupId?._id || conversation.groupId || "").toString() === (group._id || group.id).toString()
  ));

  const sortByConversation = (items, resolver) => [...items].sort((first, second) => {
    const firstConversation = resolver(first);
    const secondConversation = resolver(second);
    const firstTime = new Date(firstConversation?.lastMessage?.createdAt || firstConversation?.updatedAt || 0).getTime();
    const secondTime = new Date(secondConversation?.lastMessage?.createdAt || secondConversation?.updatedAt || 0).getTime();
    return secondTime - firstTime;
  });

  const getUnreadOverride = (...keys) => {
    for (const key of keys) {
      if (key && Object.prototype.hasOwnProperty.call(unreadCounts, key)) {
        return unreadCounts[key];
      }
    }

    return undefined;
  };

  const enrichedUsers = sortByConversation(users.map(user => {
    const conversation = findDirectConversation(user);
    const userId = (user._id || user.id || "").toString();
    const conversationId = conversation?._id?.toString();
    const unreadOverride = getUnreadOverride(conversationId, userId);
    const otherMember = (conversation?.members || []).find(m => {
      const mid = (m?._id || m?.id || m).toString();
      return mid === userId;
    });
    const profileImage = user.profileImage || otherMember?.profileImage || user.avatar || otherMember?.avatar || user.image || otherMember?.image || "";
    return {
      ...user,
      profileImage,
      avatar: profileImage,
      conversation,
      unreadCount: unreadOverride ?? conversation?.unreadCount ?? 0,
      lastMessage: conversation?.lastMessage,
    };
  }), user => user.conversation);

  const isVisibleGroupForCurrentUser = group => {
    if (!currentUserId) return true;
    const memberIds = (group.members || group.users || group.memberIds || group.membersIds || []).map(getEntityId);
    const creatorId = getEntityId(group.createdBy);
    if (memberIds.includes(currentUserId) || creatorId === currentUserId) return true;
    // Project / client channels the server returned with the user's own conversation (or that
    // already appear in the user's conversations) are accessible: the header Messenger shows them.
    return Boolean(group.conversation || findGroupConversation(group));
  };

  const visibleGroups = groups.filter(isVisibleGroupForCurrentUser);

  const enrichedGroups = sortByConversation(visibleGroups.map(group => {
    const conversation = findGroupConversation(group) || group.conversation;
    const conversationId = conversation?._id?.toString();
    const groupId = (group._id || group.id || "").toString();
    const unreadOverride = getUnreadOverride(conversationId, groupId);
    const isClient = Boolean(group.clientId || conversation?.clientId || group.groupKind === "client");
    const isProject = Boolean(group.projectId || conversation?.projectId || group.groupKind === "project");
    const rawName = (group.name || conversation?.groupName || "Group").replace(/\s*\((?:Client|Project)\)$/i, "").trim();
    const displayName = isClient ? `${rawName} (Client)` : isProject ? `${rawName} (Project)` : rawName;

    return {
      ...group,
      clientId: group.clientId || conversation?.clientId || undefined,
      projectId: group.projectId || conversation?.projectId || undefined,
      groupKind: isClient ? "client" : isProject ? "project" : (group.groupKind || "channel"),
      name: displayName,
      isGroup: true,
      groupImage: group.profileImage || group.avatar || group.image || conversation?.groupImage || "",
      profileImage: group.profileImage || group.avatar || group.image || conversation?.groupImage || "",
      avatar: group.avatar || group.profileImage || group.image || conversation?.groupImage || "",
      conversation,
      unreadCount: unreadOverride ?? conversation?.unreadCount ?? 0,
      lastMessage: conversation?.lastMessage,
    };
  }), group => group.conversation);

  const isUserOnBreak = useCallback(user => {
    const id = getEntityId(user);
    return Boolean(id && breakUsers[id]);
  }, [breakUsers]);

  const isUserOnlineNow = useCallback(user => {
    const id = getEntityId(user);
    if (!id) return false;
    if (presenceReady) return onlineUsers.includes(id);
    return isTruthyOnline(user?.isOnline || user?.online || user?.status);
  }, [presenceReady, onlineUsers]);

  useEffect(() => {
    const conversationId = location.state?.conversationId;
    if (!conversationId || openedNotification.current === location.key) return;
    const group = enrichedGroups.find(item => String(item.conversation?._id) === String(conversationId));
    if (group) { openedNotification.current = location.key; setSelectedUser(group); setActiveView("chats"); }
  }, [location.key, groups, conversations]);

  const fetchConversations = async () => {
    try {
      const res = await getConversations();
      setChatLoadErrors(previous => ({ ...previous, conversations: false }));
      setConversations(res.data.conversations || []);
      return res.data.conversations || [];
    } catch (error) {
      setChatLoadErrors(previous => ({ ...previous, conversations: true }));
    }
  };

  const fetchGroups = async () => {
    try {
      const res = await getCompanyGroups();
      setChatLoadErrors(previous => ({ ...previous, groups: false }));
      const fetchedGroups = res.data.groups || res.data.data || res.data || [];
      setGroups(Array.isArray(fetchedGroups) ? fetchedGroups : []);
      return Array.isArray(fetchedGroups) ? fetchedGroups : [];
    } catch (error) {
      setChatLoadErrors(previous => ({ ...previous, groups: true }));
    }
  };

  const fetchUsers = async () => {
    try {
      const res = await getCompanyUsers();
      setChatLoadErrors(previous => ({ ...previous, users: false }));
      const nextUsers = res.data.users || [];
      setUsers(nextUsers.map(user => ({
        ...user,
        isOnline: isTruthyOnline(user.isOnline || user.online || user.status),
      })));
      setSelectedUser(prev => {
        if (!prev || prev.isGroup) return prev;
        const previousId = (prev._id || prev.id || "").toString();
        const freshUser = nextUsers.find(user => (user._id || user.id || "").toString() === previousId);
        if (!freshUser) return prev;

        const nextProfileImage = freshUser.profileImage || freshUser.avatar || prev.profileImage;
        const nextAvatar = freshUser.avatar || freshUser.profileImage || prev.avatar;
        if (prev.profileImage === nextProfileImage && prev.avatar === nextAvatar && prev.lastSeen === freshUser.lastSeen) {
          return prev;
        }

        return {
          ...prev,
          profileImage: nextProfileImage,
          avatar: nextAvatar,
          lastSeen: freshUser.lastSeen,
        };
      });
    } catch (error) {
      setChatLoadErrors(previous => ({ ...previous, users: true }));
    }
  };

  const handleCreateGroup = async ({ name, members, avatar }) => {
    const response = await createCompanyGroup({ name, members, avatar });
    const group = response.data.group || response.data.data || response.data;
    await fetchGroups();

    if (group?._id || group?.id) {
      await createGroupConversation(group._id || group.id);
      await fetchConversations();
      setSelectedUser({ ...group, isGroup: true });
      setActiveView("chats");
    }
  };

  const handleDeleteGroup = async (group) => {
    const groupId = (group?._id || group?.id || group?.groupId || "").toString();
    if (!groupId || group.projectId || group.clientId) return;
    await deleteCompanyGroup(groupId);
    setGroups(prev => prev.filter(item => (item._id || item.id || "").toString() !== groupId));
    setConversations(prev => prev.filter(item => (
      (item.groupId?._id || item.groupId || "").toString() !== groupId
    )));
    setSelectedUser(prev => {
      const selectedId = (prev?._id || prev?.id || prev?.groupId || "").toString();
      return selectedId === groupId ? null : prev;
    });
    await Promise.allSettled([fetchGroups(), fetchConversations()]);
  };

  const handleUpdateGroup = async (group, payload) => {
    if (group.projectId || group.clientId) return;
    const groupId = (group?._id || group?.id || group?.groupId || "").toString();
    if (!groupId) return null;
    const response = await updateCompanyGroup(groupId, payload);
    const updatedGroup = response.data.group || response.data.data || response.data;
    await Promise.allSettled([fetchGroups(), fetchConversations()]);
    if (updatedGroup?._id || updatedGroup?.id) {
      setSelectedUser(prev => {
        const selectedId = (prev?._id || prev?.id || prev?.groupId || "").toString();
        if (selectedId === groupId) {
          const nextImg = updatedGroup.groupImage !== undefined
            ? updatedGroup.groupImage
            : (updatedGroup.profileImage || updatedGroup.avatar || updatedGroup.image || "");
          return {
            ...prev,
            ...updatedGroup,
            groupImage: nextImg,
            profileImage: nextImg,
            avatar: nextImg,
            image: nextImg,
            isGroup: true,
          };
        }
        return prev;
      });
    }
    return updatedGroup;
  };

  const fetchStatuses = async ({ quiet = false } = {}) => {
    if (!quiet) setStatusesLoading(true);
    setStatusesError("");
    try {
      const response = await getStatuses();
      setStatuses(response.data.statuses || []);
    } catch (error) {
      setStatusesError(error.response?.data?.message || "Unable to load statuses");
    } finally {
      if (!quiet) setStatusesLoading(false);
    }
  };

  const addStatus = async payload => {
    await createStatus(payload);
    await fetchStatuses({ quiet: true });
  };

  const deleteStatus = async statusId => {
    await deleteStatusRequest(statusId);
    setStatuses(prev => prev.filter(status => status.id !== statusId));
  };

  const viewStatus = async statusId => {
    setStatuses(prev => prev.map(status => status.id === statusId ? { ...status, viewed: true } : status));
    try {
      await markStatusViewed(statusId);
    } catch {
      fetchStatuses({ quiet: true });
    }
  };

  useEffect(() => {
    fetchUsers();
    fetchGroups();
    fetchConversations();
    // fetchStatuses();

    const userRefreshTimer = window.setInterval(fetchUsers, 60000);

    return () => {
      window.clearInterval(userRefreshTimer);
    };
  }, []);

  useEffect(() => {
    document.body.classList.add("chat-route-active");

    return () => {
      document.body.classList.remove("chat-route-active");
    };
  }, []);

  useEffect(() => {
    if (!socket) return undefined;

    const handleOnline = nextUsers => {
      const onlineIds = normalizeOnlineUserIds(nextUsers);
      setOnlineUsers(onlineIds);
      setPresenceReady(true);
    };

    const setSingleUserPresence = (payload, nextIsOnline) => {
      const userId = getEntityId(payload?.user || payload?.userId || payload);
      if (!userId) return;

      setOnlineUsers(prev => {
        const withoutUser = prev.filter(id => id?.toString() !== userId);
        return nextIsOnline ? [...withoutUser, userId] : withoutUser;
      });
      if (!nextIsOnline && payload?.lastSeen) {
        setSelectedUser(prev => (
          prev && !prev.isGroup && getEntityId(prev) === userId
            ? { ...prev, lastSeen: payload.lastSeen }
            : prev
        ));
      }
    };

    const handleDisconnect = () => setPresenceReady(false);
    const handleChatUserOnline = data => setSingleUserPresence(data, true);
    const handleChatUserOffline = data => setSingleUserPresence(data, false);
    const handleStatusUpdate = () => fetchStatuses({ quiet: true });

    const refreshOnlineUsers = () => {
      if (!socket.connected) {
        setPresenceReady(false);
        return;
      }
      socket.emit("chat:get-online-users", users => {
        handleOnline(users);
      });
    };

    // A burst of messages sends one unread update each; reload the conversation list once.
    let conversationsReloadTimer = null;
    const scheduleConversationsReload = () => {
      if (conversationsReloadTimer) return;
      conversationsReloadTimer = window.setTimeout(() => {
        conversationsReloadTimer = null;
        fetchConversations();
      }, 1500);
    };

    const handleUnread = data => {
      const currentSelected = selectedUserRef.current;
      const selectedUserId = (currentSelected?._id || currentSelected?.id || "").toString();
      const selectedConversationId = currentSelected?.conversation?._id?.toString();
      const conversationId = data.conversationId?.toString();
      const senderId = data.senderId?.toString();
      const nextCount = conversationId === selectedConversationId || senderId === selectedUserId
        ? 0
        : data.count || 0;

      setUnreadCounts(prev => ({
        ...prev,
        ...(conversationId ? {[conversationId]: nextCount} : {}),
        ...(senderId ? {[senderId]: nextCount} : {}),
      }));
      scheduleConversationsReload();
    };

    const handleBreakPresence = data => {
      const userId = (data?.userId || "").toString();
      if (!userId) return;
      setBreakUsers(prev => {
        if (!data.onBreak) {
          if (!prev[userId]) return prev;
          const next = { ...prev };
          delete next[userId];
          return next;
        }
        return { ...prev, [userId]: { since: data.since || Date.now(), reason: data.reason || data.label || "" } };
      });
    };

    socket.on("chat:online-users", handleOnline);
    socket.on("presence:break", handleBreakPresence);
    socket.on("chat:user-online", handleChatUserOnline);
    socket.on("chat:user-offline", handleChatUserOffline);
    socket.on("user:online", handleChatUserOnline);
    socket.on("user:offline", handleChatUserOffline);
    const handleMembership = async () => {
      const [nextGroups] = await Promise.all([fetchGroups(), fetchConversations()]);
      if (!nextGroups) return;
      setSelectedUser(previous => {
        if (!previous?.projectId && !previous?.clientId) return previous;
        const group = nextGroups.find(item => String(item.clientId || item.projectId) === String(previous.clientId || previous.projectId));
        return group ? { ...previous, ...group, isGroup: true } : null;
      });
    };
    socket.on("chat:project-membership-updated", handleMembership);
    socket.on("chat:unread-update", handleUnread);
    // socket.on("chat:status-update", handleStatusUpdate);
    socket.on("connect", refreshOnlineUsers);
    socket.on("disconnect", handleDisconnect);
    socket.io?.on("reconnect", refreshOnlineUsers);
    refreshOnlineUsers();
    const refreshTimer = window.setInterval(refreshOnlineUsers, 30000);
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        refreshOnlineUsers();
        fetchUsers();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      socket.off("chat:online-users", handleOnline);
      socket.off("presence:break", handleBreakPresence);
      socket.off("chat:user-online", handleChatUserOnline);
      socket.off("chat:user-offline", handleChatUserOffline);
      socket.off("user:online", handleChatUserOnline);
      socket.off("user:offline", handleChatUserOffline);
      socket.off("chat:project-membership-updated", handleMembership);
      socket.off("chat:unread-update", handleUnread);
      // socket.off("chat:status-update", handleStatusUpdate);
      socket.off("connect", refreshOnlineUsers);
      socket.off("disconnect", handleDisconnect);
      socket.io?.off("reconnect", refreshOnlineUsers);
      window.clearInterval(refreshTimer);
      window.clearTimeout(conversationsReloadTimer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [
    socket,
    isSocketConnected,
  ]);

  useEffect(() => {
    if (!selectedUser) return;

    const selectedUserId = (selectedUser._id || selectedUser.id || "").toString();
    const conversationId = selectedUser.conversation?._id?.toString();

    setUnreadCounts(prev => ({
      ...prev,
      ...(selectedUserId ? {[selectedUserId]: 0} : {}),
      ...(conversationId ? {[conversationId]: 0} : {}),
    }));
  }, [selectedUser]);

  return (
    <div
      className={`chat-page ${selectedUser ? "has-selected-chat" : "is-chat-list"} view-${activeView} chat-theme-${effectiveChatSettings.chats.theme || "system"} ${effectiveChatSettings.general.compactMode ? "chat-compact-mode" : ""}`}
      style={{ "--chat-sidebar-width": `${chatSidebarWidth}px` }}
    >
      <aside className="chat-app-rail">
        <div className="chat-rail-profile">
          <div className="chat-rail-avatar">
            {(() => {
              const avatarSrc = resolveAvatarUrl(currentUser);
              return (
                <>
                  {avatarSrc ? (
                    <img
                      src={avatarSrc}
                      alt={currentUser.name || "User"}
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                        if (e.currentTarget.nextSibling) e.currentTarget.nextSibling.style.display = "inline";
                      }}
                    />
                  ) : null}
                  <span className="chat-rail-avatar-initial" style={{ display: avatarSrc ? "none" : "inline-flex" }}>
                    {(currentUser?.name || "U").charAt(0).toUpperCase()}
                  </span>
                </>
              );
            })()}
          </div>
          <span className="chat-rail-status-dot" />
        </div>
        <nav className="chat-rail-nav" aria-label="Chat navigation">
          <button type="button" className={activeView === "chats" ? "active" : ""} onClick={() => setActiveView("chats")} title="Chats"><MessageCircle size={20} /><span>Chats</span></button>
          {/* <button type="button" className={activeView === "status" ? "active" : ""} onClick={() => setActiveView("status")} title="Status"><TimerReset size={20} /><span>Status</span></button> */}
          <button type="button" className={activeView === "calls" ? "active" : ""} onClick={() => setActiveView("calls")} title="Calls"><Phone size={20} /><span>Calls</span></button>
          <button type="button" className={activeView === "communities" ? "active" : ""} onClick={() => setActiveView("communities")} title="Channels"><Users size={20} /><span>Channels</span></button>
        </nav>
        {/* <div className="chat-rail-bottom">
          <button type="button" className={activeView === "settings" ? "active" : ""} onClick={() => setActiveView("settings")} title="Settings"><Settings size={20} /><span>Settings</span></button>
        </div> */}
      </aside>
      {activeView === "chats" && (
        <ChatSidebar
          users={enrichedUsers}
          groups={enrichedGroups}
          onlineUsers={onlineUsers}
          presenceReady={presenceReady}
          isUserOnlineNow={isUserOnlineNow}
          isUserOnBreak={isUserOnBreak}
          unreadCounts={unreadCounts}
          selectedUser={selectedUser}
          setSelectedUser={setSelectedUser}
          currentUserId={currentUserId}
          companyUsers={users}
          onCreateGroup={handleCreateGroup}
          loadError={Object.values(chatLoadErrors).some(Boolean)}
          onRetry={() => Promise.allSettled([fetchUsers(), fetchGroups(), fetchConversations()])}
        />
      )}

      {/* {activeView === "status" && (
        <StatusPanel
          statuses={statuses}
          currentUser={currentUser}
          onCreate={addStatus}
          onDelete={deleteStatus}
          onViewed={viewStatus}
          loading={statusesLoading}
          error={statusesError}
        />
      )} */}

      {activeView === "calls" && (
        <ChatCallsPanel
          calls={callHistory}
          selectedCallId={selectedCallId}
          setSelectedCallId={setSelectedCallId}
          refreshCallHistory={loadCallHistory}
          loading={callHistoryLoading}
          error={callHistoryError}
        />
      )}

      {activeView === "communities" && (
        <ChatChannelsPanel
          groups={enrichedGroups}
          setSelectedUser={setSelectedUser}
          onOpenChats={() => setActiveView("chats")}
          companyUsers={users}
          onCreateGroup={handleCreateGroup}
          currentUserId={currentUserId}
        />
      )}

      {/* {activeView === "settings" && (
        <ChatSettingsPanel currentUser={currentUser} users={users} onSettingsChange={setEffectiveChatSettings} />
      )} */}

      {activeView === "chats" && (
        <div
          className="chat-sidebar-resizer"
          role="separator"
          aria-label="Resize conversation sidebar"
          aria-orientation="vertical"
          aria-valuemin={300}
          aria-valuemax={560}
          aria-valuenow={chatSidebarWidth}
          tabIndex={0}
          onPointerDown={startSidebarResize}
          onKeyDown={event => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            const direction = event.key === "ArrowLeft" ? -1 : 1;
            const page = event.currentTarget.closest(".chat-page");
            const rail = page?.querySelector(".chat-app-rail");
            const availableMaximum = page && rail
              ? Math.max(300, page.getBoundingClientRect().width - rail.getBoundingClientRect().width - 420)
              : 560;
            const maximumWidth = Math.min(560, availableMaximum);
            setChatSidebarWidth(width => Math.min(maximumWidth, Math.max(300, width + (direction * 16))));
          }}
        >
          <span />
        </div>
      )}

      {/* Status & Settings right-side views (commented out)
      activeView === "status" ? (
        <section className="chat-empty status-page-empty">
          <div className="chat-empty-card">
            <TimerReset size={40} />
            <h2>Share updates with your team</h2>
            <p>Create photo, video or text statuses and view updates shared by your team.</p>
            <small>Status updates disappear automatically after 24 hours.</small>
          </div>
        </section>
      ) : activeView === "settings" ? (
        <section className="chat-empty chat-settings-detail">
          <div className="chat-empty-card">
            <Settings size={34} />
            <h2>Settings</h2>
            <p>Update profile, privacy, blocked contacts and chat preferences from the settings panel.</p>
          </div>
        </section>
      ) : */}
      {activeView === "calls" ? (
        <ChatCallsDetail
          call={callHistory.find(call => call.callId === selectedCallId)}
          users={enrichedUsers}
          groups={enrichedGroups}
          startCall={startCall}
        />
      ) : (
        <ChatBox
          selectedUser={selectedUser}
          currentUser={currentUser}
          users={users}
          socket={socket}
          onlineUsers={onlineUsers}
          presenceReady={presenceReady}
          isUserOnlineNow={isUserOnlineNow}
          onConversationChange={fetchConversations}
          onDeleteGroup={handleDeleteGroup}
          onUpdateGroup={handleUpdateGroup}
          onBack={() => setSelectedUser(null)}
          chatSettings={effectiveChatSettings}
        />
      )}

    </div>
  );
};

export default ChatPage;
