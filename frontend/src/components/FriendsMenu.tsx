import { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  Search,
  Send,
  User as UserIcon,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { apiClient } from '../api/client';
import { GameLanguageSwitcher } from './GameLanguageSwitcher';
import { useLanguage } from '../context/LanguageContext';
import { useMultiplayer } from '../context/MultiplayerContext';

interface SearchUserResult {
  id: string;
  nickname: string;
  avatarUrl: string | null;
  isOnline: boolean;
  friendshipStatus: 'NONE' | 'PENDING_OUTGOING' | 'PENDING_INCOMING' | 'ACCEPTED';
  requestId: string | null;
}

interface FriendsMenuProps {
  isOpen: boolean;
  onClose: () => void;
  onViewProfile: (userId: string) => void;
}

export function FriendsMenu({
  isOpen,
  onClose,
  onViewProfile,
}: FriendsMenuProps) {
  const { t } = useLanguage();
  const {
    lobby,
    friendsOverview,
    isLoadingFriends,
    refreshFriends,
    inviteFriend,
  } = useMultiplayer();

  const [activeTab, setActiveTab] = useState<'friends' | 'requests' | 'search'>(
    'friends',
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchUserResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [invitedIds, setInvitedIds] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      void refreshFriends();
      setFeedback(null);
    }
  }, [isOpen, refreshFriends]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'search') return;
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    const controller = new AbortController();
    setIsSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiClient.get<SearchUserResult[]>('/friends/search', {
          params: { q: trimmed },
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setSearchResults(res.data);
        }
      } catch {
        if (!controller.signal.aborted) {
          setSearchResults([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSearching(false);
        }
      }
    }, 260);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery, activeTab, isOpen]);

  if (!isOpen) return null;

  const { friends, incomingRequests, outgoingRequests } = friendsOverview;
  const totalRequests = incomingRequests.length + outgoingRequests.length;

  const handleSendRequest = async (targetUserId: string) => {
    setBusyId(targetUserId);
    setFeedback(null);
    try {
      const res = await apiClient.post<{
        status: 'ACCEPTED' | 'PENDING_OUTGOING';
        requestId: string;
        autoAccepted?: boolean;
      }>('/friends/request', { targetUserId });

      if (res.data.autoAccepted) {
        setFeedback(t.friendsAutoAcceptedToast);
      }

      setSearchResults((prev) =>
        prev.map((u) =>
          u.id === targetUserId
            ? {
                ...u,
                friendshipStatus: res.data.status,
                requestId: res.data.requestId,
              }
            : u,
        ),
      );
      await refreshFriends();
    } catch {
      setFeedback(t.mpErrGeneric);
    } finally {
      setBusyId(null);
    }
  };

  const handleAccept = async (requestId: string, userId?: string) => {
    setBusyId(requestId);
    try {
      await apiClient.post(`/friends/requests/${requestId}/accept`);
      if (userId) {
        setSearchResults((prev) =>
          prev.map((u) =>
            u.id === userId ? { ...u, friendshipStatus: 'ACCEPTED' } : u,
          ),
        );
      }
      await refreshFriends();
    } finally {
      setBusyId(null);
    }
  };

  const handleDeclineOrCancel = async (requestId: string) => {
    setBusyId(requestId);
    try {
      await apiClient.post(`/friends/requests/${requestId}/decline`);
      await refreshFriends();
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveFriend = async (friendUserId: string) => {
    setBusyId(friendUserId);
    try {
      await apiClient.delete(`/friends/${friendUserId}`);
      await refreshFriends();
    } finally {
      setBusyId(null);
    }
  };

  const handleInviteToLobby = async (friendUserId: string) => {
    const res = await inviteFriend(friendUserId);
    if (res.ok) {
      setInvitedIds((prev) => ({ ...prev, [friendUserId]: true }));
      window.setTimeout(() => {
        setInvitedIds((prev) => {
          const next = { ...prev };
          delete next[friendUserId];
          return next;
        });
      }, 4000);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="friends-modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="friends-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="auth-modal-header">
          <div className="auth-modal-brand">
            <Users size={20} />
            <h2 id="friends-modal-title">{t.friendsTitle}</h2>
          </div>
          <div className="modal-header-actions">
            <GameLanguageSwitcher />
            <button
              type="button"
              className="modal-close-btn"
              aria-label={t.modalCloseBtn}
              onClick={onClose}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="mp-modal-tabs three-cols">
          <button
            type="button"
            className={`mp-modal-tab ${activeTab === 'friends' ? 'active' : ''}`}
            onClick={() => setActiveTab('friends')}
          >
            <Users size={15} />
            <span>
              {t.friendsTabList} ({friends.length})
            </span>
          </button>
          <button
            type="button"
            className={`mp-modal-tab ${activeTab === 'requests' ? 'active' : ''}`}
            onClick={() => setActiveTab('requests')}
          >
            <Clock size={15} />
            <span>{t.friendsTabRequests}</span>
            {incomingRequests.length > 0 && (
              <span className="nav-badge-count">{incomingRequests.length}</span>
            )}
            {incomingRequests.length === 0 && totalRequests > 0 && (
              <span className="friends-subcount">({totalRequests})</span>
            )}
          </button>
          <button
            type="button"
            className={`mp-modal-tab ${activeTab === 'search' ? 'active' : ''}`}
            onClick={() => setActiveTab('search')}
          >
            <Search size={15} />
            <span>{t.friendsTabSearch}</span>
          </button>
        </div>

        {feedback && (
          <div className="mp-status-banner success">
            <CheckCircle2 size={15} />
            <span>{feedback}</span>
          </div>
        )}

        <div className="friends-modal-body">
          {activeTab === 'friends' && (
            <>
              {isLoadingFriends && friends.length === 0 ? (
                <div className="friends-empty-state">
                  <Loader2 size={22} className="spin-icon" />
                  <span>{t.loading}</span>
                </div>
              ) : friends.length === 0 ? (
                <div className="friends-empty-state">
                  <Users size={28} />
                  <p>{t.friendsEmptyList}</p>
                </div>
              ) : (
                <div className="friends-list">
                  {friends.map((friend) => (
                    <div key={friend.id} className="friend-row-card">
                      <button
                        type="button"
                        className="friend-identity-btn"
                        onClick={() => onViewProfile(friend.id)}
                      >
                        <div className="friend-avatar-wrap">
                          {friend.avatarUrl ? (
                            <img
                              src={friend.avatarUrl}
                              alt={friend.nickname}
                              className="friend-avatar-img"
                            />
                          ) : (
                            <div className="friend-avatar-fallback">
                              <UserIcon size={18} />
                            </div>
                          )}
                          <span
                            className={`presence-dot ${friend.isOnline ? 'online' : 'offline'}`}
                            title={
                              friend.isOnline
                                ? t.mpOnlineLabel
                                : t.mpOfflineLabel
                            }
                          />
                        </div>
                        <div className="friend-meta">
                          <strong>{friend.nickname}</strong>
                          <span
                            className={`friend-status-text ${friend.isOnline ? 'online' : ''}`}
                          >
                            {friend.isOnline
                              ? t.mpOnlineLabel
                              : t.mpOfflineLabel}
                          </span>
                        </div>
                      </button>

                      <div className="friend-row-actions">
                        <button
                          type="button"
                          className="friend-mini-btn"
                          onClick={() => onViewProfile(friend.id)}
                        >
                          <UserIcon size={14} />
                          <span>{t.friendsViewProfileBtn}</span>
                        </button>

                        {lobby && (
                          <button
                            type="button"
                            className="friend-mini-btn primary"
                            disabled={Boolean(invitedIds[friend.id])}
                            onClick={() => void handleInviteToLobby(friend.id)}
                          >
                            {invitedIds[friend.id] ? (
                              <>
                                <Check size={14} />
                                <span>{t.mpInvitedBtn}</span>
                              </>
                            ) : (
                              <>
                                <Send size={14} />
                                <span>{t.friendsInviteLobbyBtn}</span>
                              </>
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          className="friend-mini-btn danger"
                          disabled={busyId === friend.id}
                          title={t.friendsRemoveBtn}
                          onClick={() => void handleRemoveFriend(friend.id)}
                        >
                          <UserMinus size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {activeTab === 'requests' && (
            <div className="friends-requests-sections">
              <div className="friends-subsection">
                <h4>
                  {t.friendsIncomingTitle} ({incomingRequests.length})
                </h4>
                {incomingRequests.length === 0 ? (
                  <p className="friends-muted-note">{t.friendsNoIncoming}</p>
                ) : (
                  <div className="friends-list">
                    {incomingRequests.map((req) => (
                      <div key={req.id} className="friend-row-card">
                        <button
                          type="button"
                          className="friend-identity-btn"
                          onClick={() => onViewProfile(req.user.id)}
                        >
                          <div className="friend-avatar-wrap">
                            {req.user.avatarUrl ? (
                              <img
                                src={req.user.avatarUrl}
                                alt={req.user.nickname}
                                className="friend-avatar-img"
                              />
                            ) : (
                              <div className="friend-avatar-fallback">
                                <UserIcon size={18} />
                              </div>
                            )}
                            <span
                              className={`presence-dot ${req.user.isOnline ? 'online' : 'offline'}`}
                            />
                          </div>
                          <div className="friend-meta">
                            <strong>{req.user.nickname}</strong>
                            <span className="friend-status-text">
                              {req.user.isOnline
                                ? t.mpOnlineLabel
                                : t.mpOfflineLabel}
                            </span>
                          </div>
                        </button>

                        <div className="friend-row-actions">
                          <button
                            type="button"
                            className="friend-mini-btn primary"
                            disabled={busyId === req.id}
                            onClick={() =>
                              void handleAccept(req.id, req.user.id)
                            }
                          >
                            <Check size={14} />
                            <span>{t.friendsAcceptBtn}</span>
                          </button>
                          <button
                            type="button"
                            className="friend-mini-btn danger"
                            disabled={busyId === req.id}
                            onClick={() => void handleDeclineOrCancel(req.id)}
                          >
                            <X size={14} />
                            <span>{t.friendsDeclineBtn}</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="friends-subsection">
                <h4>
                  {t.friendsOutgoingTitle} ({outgoingRequests.length})
                </h4>
                {outgoingRequests.length === 0 ? (
                  <p className="friends-muted-note">{t.friendsNoOutgoing}</p>
                ) : (
                  <div className="friends-list">
                    {outgoingRequests.map((req) => (
                      <div key={req.id} className="friend-row-card">
                        <button
                          type="button"
                          className="friend-identity-btn"
                          onClick={() => onViewProfile(req.user.id)}
                        >
                          <div className="friend-avatar-wrap">
                            {req.user.avatarUrl ? (
                              <img
                                src={req.user.avatarUrl}
                                alt={req.user.nickname}
                                className="friend-avatar-img"
                              />
                            ) : (
                              <div className="friend-avatar-fallback">
                                <UserIcon size={18} />
                              </div>
                            )}
                            <span
                              className={`presence-dot ${req.user.isOnline ? 'online' : 'offline'}`}
                            />
                          </div>
                          <div className="friend-meta">
                            <strong>{req.user.nickname}</strong>
                            <span className="friend-status-text">
                              {t.friendsPendingBadge}
                            </span>
                          </div>
                        </button>

                        <div className="friend-row-actions">
                          <button
                            type="button"
                            className="friend-mini-btn"
                            disabled={busyId === req.id}
                            onClick={() => void handleDeclineOrCancel(req.id)}
                          >
                            <X size={14} />
                            <span>{t.friendsCancelBtn}</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'search' && (
            <div className="friends-search-pane">
              <div className="search-box">
                <Search size={18} />
                <input
                  type="text"
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t.friendsSearchPlaceholder}
                />
                {isSearching && <Loader2 size={16} className="spin-icon" />}
              </div>

              {searchQuery.trim().length < 2 ? (
                <p className="friends-muted-note">{t.friendsSearchHint}</p>
              ) : !isSearching && searchResults.length === 0 ? (
                <p className="friends-muted-note">{t.friendsSearchEmpty}</p>
              ) : (
                <div className="friends-list">
                  {searchResults.map((user) => (
                    <div key={user.id} className="friend-row-card">
                      <button
                        type="button"
                        className="friend-identity-btn"
                        onClick={() => onViewProfile(user.id)}
                      >
                        <div className="friend-avatar-wrap">
                          {user.avatarUrl ? (
                            <img
                              src={user.avatarUrl}
                              alt={user.nickname}
                              className="friend-avatar-img"
                            />
                          ) : (
                            <div className="friend-avatar-fallback">
                              <UserIcon size={18} />
                            </div>
                          )}
                          <span
                            className={`presence-dot ${user.isOnline ? 'online' : 'offline'}`}
                          />
                        </div>
                        <div className="friend-meta">
                          <strong>{user.nickname}</strong>
                          <span
                            className={`friend-status-text ${user.isOnline ? 'online' : ''}`}
                          >
                            {user.isOnline ? t.mpOnlineLabel : t.mpOfflineLabel}
                          </span>
                        </div>
                      </button>

                      <div className="friend-row-actions">
                        <button
                          type="button"
                          className="friend-mini-btn"
                          onClick={() => onViewProfile(user.id)}
                        >
                          <UserIcon size={14} />
                          <span>{t.friendsViewProfileBtn}</span>
                        </button>

                        {user.friendshipStatus === 'ACCEPTED' ? (
                          <span className="friend-status-pill accepted">
                            <UserCheck size={14} />
                            {t.friendsAlreadyBadge}
                          </span>
                        ) : user.friendshipStatus === 'PENDING_OUTGOING' ? (
                          <span className="friend-status-pill pending">
                            <Clock size={14} />
                            {t.friendsPendingBadge}
                          </span>
                        ) : user.friendshipStatus === 'PENDING_INCOMING' &&
                          user.requestId ? (
                          <button
                            type="button"
                            className="friend-mini-btn primary"
                            disabled={busyId === user.requestId}
                            onClick={() =>
                              void handleAccept(user.requestId!, user.id)
                            }
                          >
                            <Check size={14} />
                            <span>{t.friendsAcceptBtn}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="friend-mini-btn primary"
                            disabled={busyId === user.id}
                            onClick={() => void handleSendRequest(user.id)}
                          >
                            <UserPlus size={14} />
                            <span>{t.friendsAddBtn}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
