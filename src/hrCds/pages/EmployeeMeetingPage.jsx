import { accountStorage } from '../../utils/authSession';
import React, { useEffect, useState } from "react";
import axios from "../../utils/axiosConfig";
import API_URL from "../../config";
import { toast } from "react-toastify";
import { useNavigate } from "react-router-dom";
import '../Css/EmployeeMeetingPage.css';

// QA B06: the API sends `date` as a full ISO timestamp ("2026-05-25T00:00:00.000Z"), so the old
// `new Date(`${date}T${time}`)` was an Invalid Date. That made every past meeting show "Upcoming"
// while the Upcoming counter stayed 0. Build the date from the local calendar day + meeting time.
const getMeetingStart = (meeting = {}) => {
  const raw = meeting.date;
  if (!raw) return null;
  let year; let month; let day;
  const plain = typeof raw === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw);
  if (plain) {
    [year, month, day] = raw.split("-").map(Number);
    month -= 1;
  } else {
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return null;
    year = parsed.getFullYear(); month = parsed.getMonth(); day = parsed.getDate();
  }
  const [hours = 0, minutes = 0] = String(meeting.time || "00:00").split(":").map(value => Number(value) || 0);
  return new Date(year, month, day, hours, minutes, 0, 0);
};

// Recurring meetings are shown at their next occurrence instead of the original (past) date.
const getMeetingDateTime = (meeting = {}, now = new Date()) => {
  const start = getMeetingStart(meeting);
  if (!start) return null;
  const recurring = String(meeting.recurring || "No");
  if (start >= now || !["Daily", "Weekly"].includes(recurring)) return start;
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), start.getHours(), start.getMinutes());
  if (recurring === "Daily") {
    if (next < now) next.setDate(next.getDate() + 1);
    return next;
  }
  const dayDiff = (start.getDay() - next.getDay() + 7) % 7;
  next.setDate(next.getDate() + dayDiff);
  if (next < now) next.setDate(next.getDate() + 7);
  return next;
};

export default function EmployeeMeetingPage() {
  const navigate = useNavigate();
  const [userId, setUserId] = useState(null);
  const [userName, setUserName] = useState("");
  const [meetings, setMeetings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState("all");

  
  useEffect(() => {
    const storedUser = JSON.parse(accountStorage.getItem("user"));
    const id = storedUser?._id || storedUser?.id || accountStorage.getItem("userId");
    const name = storedUser?.name || "Employee";
    
    if (!id) {
      toast.error("No user found. Please log in again.");
      return;
    }
    setUserId(id);
    setUserName(name);
  }, []);

  
  const fetchMeetings = async (id) => {
    if (!id) return;
    setLoading(true);
    try {
      const res = await axios.get(`${API_URL}/meetings/user/${id}`, { params: { page: 1, limit: 100 } });
      if (Array.isArray(res.data)) {
        setMeetings(res.data);
      } else {
        setMeetings(res.data?.data || res.data?.meetings || []);
      }
    } catch (err) {
      console.error("Error fetching meetings:", err);
      toast.error("Failed to load meetings");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  
  useEffect(() => {
    if (userId) fetchMeetings(userId);
  }, [userId]);

  
  const markSeen = async (meetingId) => {
    if (!userId) return;
    try {
      await axios.post(`${API_URL}/meetings/mark-viewed`, {
        meetingId,
        userId,
      });
      toast.success("Marked as seen!");
      fetchMeetings(userId);
    } catch (err) {
      console.error("Mark Seen error:", err);
      toast.error("Failed to update status");
    }
  };

  
  const handleRefresh = () => {
    if (!userId) return;
    setRefreshing(true);
    fetchMeetings(userId);
  };

  
  const filteredMeetings = meetings.filter(meeting => {
    const now = new Date();
    const meetingDate = getMeetingDateTime(meeting, now);
    if (!meetingDate) return filter === "all" || (filter === "unseen" && !meeting.viewed);
    
    switch (filter) {
      case "upcoming":
        return meetingDate >= now;
      case "past":
        return meetingDate < now;
      case "unseen":
        return !meeting.viewed;
      default:
        return true;
    }
  });

  
  const getMeetingStatus = (meeting) => {
    const now = new Date();
    const meetingDate = getMeetingDateTime(meeting, now);

    if (!meetingDate || meetingDate < now) {
      return { type: "past", text: "Completed", color: "#6b7280" };
    } else if (meetingDate.toDateString() === now.toDateString()) {
      return { type: "today", text: "Today", color: "#10b981" };
    } else {
      return { type: "upcoming", text: "Upcoming", color: "#3b82f6" };
    }
  };

  
  const formatTime = (time) => {
    return new Date(`2000-01-01T${time}`).toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    });
  };

  
  const formatDate = (meetingOrDate) => {
    const date = typeof meetingOrDate === "object" && meetingOrDate !== null && !(meetingOrDate instanceof Date)
      ? (getMeetingDateTime(meetingOrDate) || new Date(meetingOrDate.date))
      : new Date(meetingOrDate);
    if (Number.isNaN(date.getTime())) return "—";
    const now = new Date();
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);

    if (date.toDateString() === now.toDateString()) {
      return "Today";
    } else if (date.toDateString() === tomorrow.toDateString()) {
      return "Tomorrow";
    } else {
      return date.toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      });
    }
  };

  
  const totalMeetings = meetings.length;
  const unseenCount = meetings.filter(m => !m.viewed).length;
  const upcomingCount = meetings.filter(m => {
    const meetingDate = getMeetingDateTime(m);
    return Boolean(meetingDate) && meetingDate >= new Date();
  }).length;
  const todayCount = meetings.filter(m => {
    const meetingDate = getMeetingDateTime(m);
    const today = new Date();
    return Boolean(meetingDate) && meetingDate.toDateString() === today.toDateString();
  }).length;

  
  if (loading) {
    return (
      <div className="emp-meeting-loading-container">
        <div className="emp-meeting-spinner"></div>
        <p className="emp-meeting-loading-text">Loading your meetings...</p>
      </div>
    );
  }

  return (
    <div className="emp-meeting-container">
      
      <div className="emp-meeting-header">
        <div className="emp-meeting-header-content">
          <div className="emp-meeting-header-left">
            <div className="emp-meeting-header-icon">📅</div>
            <div>
              <h1 className="emp-meeting-header-title">My Meetings</h1>
              <p className="emp-meeting-header-subtitle">
                Hello, {userName}! Here are your scheduled meetings
              </p>
            </div>
          </div>
          <div className="emp-meeting-header-stats">
            <div className="emp-meeting-header-stat-card">
              <span className="emp-meeting-header-stat-number">{totalMeetings}</span>
              <span className="emp-meeting-header-stat-label">Total</span>
            </div>
            <div className="emp-meeting-header-stat-card">
              <span className="emp-meeting-header-stat-number">{unseenCount}</span>
              <span className="emp-meeting-header-stat-label">Unseen</span>
            </div>
          </div>
        </div>
      </div>

      
      <div className="emp-meeting-stats-grid">
        <div className="emp-meeting-stat-card">
          <div className="emp-meeting-stat-card-icon blue">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
              <line x1="16" y1="2" x2="16" y2="6"/>
              <line x1="8" y1="2" x2="8" y2="6"/>
              <line x1="3" y1="10" x2="21" y2="10"/>
            </svg>
          </div>
          <div className="emp-meeting-stat-card-content">
            <span className="emp-meeting-stat-card-number">{totalMeetings}</span>
            <span className="emp-meeting-stat-card-label">Total Meetings</span>
          </div>
        </div>

        <div className="emp-meeting-stat-card">
          <div className="emp-meeting-stat-card-icon green">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10"/>
              <polyline points="12 6 12 12 16 14"/>
            </svg>
          </div>
          <div className="emp-meeting-stat-card-content">
            <span className="emp-meeting-stat-card-number">{todayCount}</span>
            <span className="emp-meeting-stat-card-label">Today's Meetings</span>
          </div>
        </div>

        <div className="emp-meeting-stat-card">
          <div className="emp-meeting-stat-card-icon orange">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
              <circle cx="12" cy="7" r="4"/>
            </svg>
          </div>
          <div className="emp-meeting-stat-card-content">
            <span className="emp-meeting-stat-card-number">{upcomingCount}</span>
            <span className="emp-meeting-stat-card-label">Upcoming</span>
          </div>
        </div>

        <div className="emp-meeting-stat-card">
          <div className="emp-meeting-stat-card-icon purple">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
              <circle cx="12" cy="12" r="3"/>
            </svg>
          </div>
          <div className="emp-meeting-stat-card-content">
            <span className="emp-meeting-stat-card-number">{unseenCount}</span>
            <span className="emp-meeting-stat-card-label">Unseen</span>
          </div>
        </div>
      </div>

      {/* Controls Section */}
      <div className="emp-meeting-controls">
        <div className="emp-meeting-filter-tabs">
          <button
            className={`emp-meeting-filter-tab ${filter === "all" ? "active" : ""}`}
            onClick={() => setFilter("all")}
          >
            All Meetings
          </button>
          <button
            className={`emp-meeting-filter-tab ${filter === "upcoming" ? "active" : ""}`}
            onClick={() => setFilter("upcoming")}
          >
            Upcoming
          </button>
          <button
            className={`emp-meeting-filter-tab ${filter === "past" ? "active" : ""}`}
            onClick={() => setFilter("past")}
          >
            Past
          </button>
          <button
            className={`emp-meeting-filter-tab ${filter === "unseen" ? "active" : ""}`}
            onClick={() => setFilter("unseen")}
          >
            Unseen
          </button>
        </div>

        <button 
          onClick={handleRefresh} 
          disabled={refreshing}
          className="emp-meeting-refresh-button"
        >
          {refreshing ? (
            <>
              <div className="emp-meeting-small-spinner"></div>
              Refreshing...
            </>
          ) : (
            "🔄 Refresh"
          )}
        </button>
      </div>

      {/* Meetings List */}
      <div className="emp-meeting-section">
        {filteredMeetings.length === 0 ? (
          <div className="emp-meeting-empty-state">
            <div className="emp-meeting-empty-icon">📅</div>
            <h3 className="emp-meeting-empty-title">
              {filter === "all" ? "No Meetings Scheduled" :
               filter === "upcoming" ? "No Upcoming Meetings" :
               filter === "past" ? "No Past Meetings" : "No Unseen Meetings"}
            </h3>
            <p className="emp-meeting-empty-text">
              {filter === "all" ? "You don't have any meetings scheduled yet." :
               filter === "unseen" ? "You've seen all your meetings! 🎉" :
               `No ${filter} meetings found.`}
            </p>
            {filter !== "all" && (
              <button 
                onClick={() => setFilter("all")}
                className="emp-meeting-view-all-button"
              >
                View All Meetings
              </button>
            )}
          </div>
        ) : (
          <div className="emp-meeting-grid">
            {filteredMeetings.map((meeting) => {
              const status = getMeetingStatus(meeting);
              const isToday = status.type === "today";
              const isUpcoming = status.type === "upcoming";
              const isPast = status.type === "past";
              const isCiisMeet = meeting.mode === "ciis" && !!meeting.meetingCode;
              const liveCount = meeting.live?.participantsCount || 0;
              
              return (
                <div key={meeting._id} className="emp-meeting-card">
                  <div className={`emp-meeting-card-border ${isToday ? "today" : isUpcoming ? "upcoming" : "past"}`}></div>
                  <div className="emp-meeting-card-content">
                    <div className="emp-meeting-card-header">
                      <div className="emp-meeting-title-section">
                        <h3 className="emp-meeting-title">{meeting.title}</h3>
                        <div className="emp-meeting-badges">
                          <span 
                            className="emp-meeting-status-badge"
                            style={{ backgroundColor: status.color }}
                          >
                            {status.text}
                          </span>
                          {liveCount > 0 && (
                            <span className="emp-meeting-live-badge">● Live · {liveCount}</span>
                          )}
                          <span className={`emp-meeting-view-badge ${meeting.viewed ? "viewed" : "unseen"}`}>
                            {meeting.viewed ? "✓ Seen" : "👁 Unseen"}
                          </span>
                        </div>
                      </div>
                    </div>

                    {meeting.description && (
                      <p className="emp-meeting-description">{meeting.description}</p>
                    )}

                    <div className="emp-meeting-details">
                      <div className="emp-meeting-detail-row">
                        <div className="emp-meeting-detail-item">
                          <span className="emp-meeting-detail-icon">📅</span>
                          <div>
                            <div className="emp-meeting-detail-label">Date</div>
                            <div className="emp-meeting-detail-value">
                              {formatDate(meeting)}
                            </div>
                          </div>
                        </div>
                        <div className="emp-meeting-detail-item">
                          <span className="emp-meeting-detail-icon">🕒</span>
                          <div>
                            <div className="emp-meeting-detail-label">Time</div>
                            <div className="emp-meeting-detail-value">
                              {formatTime(meeting.time)}
                            </div>
                          </div>
                        </div>
                      </div>
                      
                      {meeting.recurring && meeting.recurring !== "No" && (
                        <div className="emp-meeting-detail-item">
                          <span className="emp-meeting-detail-icon">🔄</span>
                          <div>
                            <div className="emp-meeting-detail-label">Recurrence</div>
                            <div className="emp-meeting-detail-value">{meeting.recurring}</div>
                          </div>
                        </div>
                      )}
                      
                      {isCiisMeet ? (
                        <button
                          type="button"
                          className={liveCount > 0 ? "emp-meeting-join-button live" : "emp-meeting-join-button"}
                          onClick={() => navigate(`/ciisUser/meet/${meeting.meetingCode}`)}
                        >
                          🎥 {liveCount > 0 ? "Join now" : "Join meeting"}
                        </button>
                      ) : meeting.link && (
                        <div className="emp-meeting-detail-item" style={{ marginTop: '10px' }}>
                          <span className="emp-meeting-detail-icon">🔗</span>
                          <div>
                            <div className="emp-meeting-detail-label">Meeting Link</div>
                            <div className="emp-meeting-detail-value">
                              <a href={meeting.link.startsWith('http') ? meeting.link : `https://${meeting.link}`} target="_blank" rel="noopener noreferrer" style={{ color: '#3b82f6', textDecoration: 'underline', fontWeight: '600' }}>
                                Join Meeting
                              </a>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Action Button */}
                    {!isPast && (
                      <div className="emp-meeting-action-section">
                        {!meeting.viewed && (
                          <button 
                            onClick={() => markSeen(meeting._id)}
                            className="emp-meeting-mark-seen-button"
                          >
                            <span className="emp-meeting-button-icon">👁️</span>
                            Mark as Seen
                          </button>
                        )}
                      </div>
                    )}

                    {/* Past Meeting Note */}
                    {isPast && !meeting.viewed && (
                      <div className="emp-meeting-past-note">
                        <span className="emp-meeting-past-icon">💡</span>
                        This meeting has passed but you haven't marked it as seen
                      </div>
                    )}

                    
                    {meeting.viewed && (
                      <div className="emp-meeting-seen-note">
                        <span className="emp-meeting-seen-icon">✓</span>
                        You've marked this meeting as seen
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer Stats */}
      <div className="emp-meeting-footer">
        <div className="emp-meeting-footer-stats">
          <span className="emp-meeting-footer-stat">
            📊 Showing {filteredMeetings.length} of {meetings.length} meetings
          </span>
          <span className="emp-meeting-footer-stat">
            👁️ {unseenCount} unseen
          </span>
          <span className="emp-meeting-footer-stat">
            📅 {todayCount} today
          </span>
        </div>
      </div>
    </div>
  );
}
