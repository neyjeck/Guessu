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
    <div
      className="editorial-modal-backdrop drawer-mobile"
      data-hue-mode="friends"
      onClick={onClose}
    >
      <div
        className="editorial-modal-dialog friends-editorial-dialog kinetic-drawer-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="friends-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="editorial-modal-head mp-tournament-head">
          <div className="mp-tournament-head-left">
            <span className="game-header-banner-icon compact" aria-hidden="true">
              <Users size={18} strokeWidth={2} />
            </span>
            <div className="editorial-modal-title-group">
              <span className="editorial-kicker font-mono">{t.friendsKicker}</span>
              <h2 id="friends-modal-title" className="editorial-modal-title">
                <span>{t.friendsTitle}</span>
              </h2>
            </div>
          </div>
          <button
            type="button"
            className="editorial-icon-close"
            aria-label={t.modalCloseBtn}
            onClick={onClose}
          >
            <X size={17} strokeWidth={1.75} />
          </button>
        </div>

        <div className="editorial-tab-bar three-cols" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'friends'}
            className={`editorial-tab-btn ${activeTab === 'friends' ? 'active' : ''}`}
            onClick={() => setActiveTab('friends')}
          >
            <Users size={14} strokeWidth={1.75} />
            <span>{t.friendsTabList}</span>
            <span className="editorial-tab-count font-mono">
              {friends.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'requests'}
            className={`editorial-tab-btn ${activeTab === 'requests' ? 'active' : ''}`}
            onClick={() => setActiveTab('requests')}
          >
            <Clock size={14} strokeWidth={1.75} />
            <span>{t.friendsTabRequests}</span>
            {incomingRequests.length > 0 ? (
              <span className="editorial-nav-dot">{incomingRequests.length}</span>
            ) : totalRequests > 0 ? (
              <span className="editorial-tab-count font-mono">
                {totalRequests}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'search'}
            className={`editorial-tab-btn ${activeTab === 'search' ? 'active' : ''}`}
            onClick={() => setActiveTab('search')}
          >
            <Search size={14} strokeWidth={1.75} />
            <span>{t.friendsTabSearch}</span>
          </button>
        </div>

        {feedback && (
          <div className="editorial-notice-row success mx-dialog">
            <CheckCircle2 size={14} strokeWidth={1.75} />
            <span>{feedback}</span>
          </div>
        )}

        <div className="editorial-modal-body friends-scroll-body">
          {activeTab === 'friends' && (
            <>
              {isLoadingFriends && friends.length === 0 ? (
                <div className="editorial-inline-empty">
                  <Loader2 size={20} strokeWidth={1.75} className="spin-icon" />
                  <span className="font-mono">{t.loading}</span>
                </div>
              ) : friends.length === 0 ? (
                <div className="editorial-inline-empty">
                  <Users size={24} strokeWidth={1.75} />
                  <p>{t.friendsEmptyList}</p>
                </div>
              ) : (
                <div className="friends-editorial-list">
                  {friends.map((friend) => (
                    <div key={friend.id} className="friends-editorial-row">
                      <button
                        type="button"
                        className="friends-row-identity"
                        onClick={() => onViewProfile(friend.id)}
                      >
                        <span className="editorial-avatar-wrap">
                          <span className="editorial-avatar-box sm">
                            {friend.avatarUrl ? (
                              <img
                                src={friend.avatarUrl}
                                alt={friend.nickname}
                                className="editorial-avatar-img"
                              />
                            ) : (
                              <UserIcon size={15} strokeWidth={1.75} />
                            )}
                          </span>
                          <span
                            className={`editorial-status-dot ${
                              friend.isOnline ? 'online' : 'offline'
                            }`}
                            title={
                              friend.isOnline
                                ? t.mpOnlineLabel
                                : t.mpOfflineLabel
                            }
                          />
                        </span>
                        <span className="friends-row-meta">
                          <strong>{friend.nickname}</strong>
                          <span
                            className={`friends-row-status font-mono ${
                              friend.isOnline ? 'online' : ''
                            }`}
                          >
                            {friend.isOnline
                              ? t.mpOnlineLabel
                              : t.mpOfflineLabel}
                          </span>
                        </span>
                      </button>

                      <div className="friends-row-actions">
                        <button
                          type="button"
                          className="btn-tactile btn-tactile-secondary sm"
                          onClick={() => onViewProfile(friend.id)}
                        >
                          <UserIcon size={13} strokeWidth={2} />
                          <span>{t.friendsViewProfileBtn}</span>
                        </button>

                        {lobby && (
                          <button
                            type="button"
                            className="btn-tactile btn-tactile-primary sm"
                            disabled={Boolean(invitedIds[friend.id])}
                            onClick={() => void handleInviteToLobby(friend.id)}
                          >
                            {invitedIds[friend.id] ? (
                              <>
                                <Check size={13} strokeWidth={2} />
                                <span>{t.mpInvitedBtn}</span>
                              </>
                            ) : (
                              <>
                                <Send size={13} strokeWidth={2} />
                                <span>{t.friendsInviteLobbyBtn}</span>
                              </>
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          className="btn-tactile btn-tactile-ghost sm danger icon-only"
                          disabled={busyId === friend.id}
                          title={t.friendsRemoveBtn}
                          aria-label={t.friendsRemoveBtn}
                          onClick={() => void handleRemoveFriend(friend.id)}
                        >
                          <UserMinus size={13} strokeWidth={2} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {activeTab === 'requests' && (
            <div className="friends-requests-stack">
              <div className="friends-subblock">
                <div className="friends-subhead font-mono">
                  <span>{t.friendsIncomingTitle}</span>
                  <span>{incomingRequests.length}</span>
                </div>
                {incomingRequests.length === 0 ? (
                  <p className="editorial-muted-note">{t.friendsNoIncoming}</p>
                ) : (
                  <div className="friends-editorial-list">
                    {incomingRequests.map((req) => (
                      <div key={req.id} className="friends-editorial-row">
                        <button
                          type="button"
                          className="friends-row-identity"
                          onClick={() => onViewProfile(req.user.id)}
                        >
                          <span className="editorial-avatar-wrap">
                            <span className="editorial-avatar-box sm">
                              {req.user.avatarUrl ? (
                                <img
                                  src={req.user.avatarUrl}
                                  alt={req.user.nickname}
                                  className="editorial-avatar-img"
                                />
                              ) : (
                                <UserIcon size={15} strokeWidth={1.75} />
                              )}
                            </span>
                            <span
                              className={`editorial-status-dot ${
                                req.user.isOnline ? 'online' : 'offline'
                              }`}
                            />
                          </span>
                          <span className="friends-row-meta">
                            <strong>{req.user.nickname}</strong>
                            <span
                              className={`friends-row-status font-mono ${
                                req.user.isOnline ? 'online' : ''
                              }`}
                            >
                              {req.user.isOnline
                                ? t.mpOnlineLabel
                                : t.mpOfflineLabel}
                            </span>
                          </span>
                        </button>

                        <div className="friends-row-actions">
                          <button
                            type="button"
                            className="btn-tactile btn-tactile-primary sm"
                            disabled={busyId === req.id}
                            onClick={() =>
                              void handleAccept(req.id, req.user.id)
                            }
                          >
                            <Check size={13} strokeWidth={2} />
                            <span>{t.friendsAcceptBtn}</span>
                          </button>
                          <button
                            type="button"
                            className="btn-tactile btn-tactile-ghost sm danger"
                            disabled={busyId === req.id}
                            onClick={() => void handleDeclineOrCancel(req.id)}
                          >
                            <X size={13} strokeWidth={2} />
                            <span>{t.friendsDeclineBtn}</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="friends-subblock">
                <div className="friends-subhead font-mono">
                  <span>{t.friendsOutgoingTitle}</span>
                  <span>{outgoingRequests.length}</span>
                </div>
                {outgoingRequests.length === 0 ? (
                  <p className="editorial-muted-note">{t.friendsNoOutgoing}</p>
                ) : (
                  <div className="friends-editorial-list">
                    {outgoingRequests.map((req) => (
                      <div key={req.id} className="friends-editorial-row">
                        <button
                          type="button"
                          className="friends-row-identity"
                          onClick={() => onViewProfile(req.user.id)}
                        >
                          <span className="editorial-avatar-wrap">
                            <span className="editorial-avatar-box sm">
                              {req.user.avatarUrl ? (
                                <img
                                  src={req.user.avatarUrl}
                                  alt={req.user.nickname}
                                  className="editorial-avatar-img"
                                />
                              ) : (
                                <UserIcon size={15} strokeWidth={1.75} />
                              )}
                            </span>
                            <span
                              className={`editorial-status-dot ${
                                req.user.isOnline ? 'online' : 'offline'
                              }`}
                            />
                          </span>
                          <span className="friends-row-meta">
                            <strong>{req.user.nickname}</strong>
                            <span className="friends-row-status font-mono">
                              {t.friendsPendingBadge}
                            </span>
                          </span>
                        </button>

                        <div className="friends-row-actions">
                          <button
                            type="button"
                            className="btn-tactile btn-tactile-secondary sm"
                            disabled={busyId === req.id}
                            onClick={() => void handleDeclineOrCancel(req.id)}
                          >
                            <X size={13} strokeWidth={2} />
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
            <div className="friends-search-stack">
              <div className="search-box">
                <Search size={16} strokeWidth={1.75} />
                <input
                  type="text"
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t.friendsSearchPlaceholder}
                />
                {isSearching && (
                  <Loader2 size={15} strokeWidth={1.75} className="spin-icon" />
                )}
              </div>

              {searchQuery.trim().length < 2 ? (
                <p className="editorial-muted-note">{t.friendsSearchHint}</p>
              ) : !isSearching && searchResults.length === 0 ? (
                <p className="editorial-muted-note">{t.friendsSearchEmpty}</p>
              ) : (
                <div className="friends-editorial-list">
                  {searchResults.map((user) => (
                    <div key={user.id} className="friends-editorial-row">
                      <button
                        type="button"
                        className="friends-row-identity"
                        onClick={() => onViewProfile(user.id)}
                      >
                        <span className="editorial-avatar-wrap">
                          <span className="editorial-avatar-box sm">
                            {user.avatarUrl ? (
                              <img
                                src={user.avatarUrl}
                                alt={user.nickname}
                                className="editorial-avatar-img"
                              />
                            ) : (
                              <UserIcon size={15} strokeWidth={1.75} />
                            )}
                          </span>
                          <span
                            className={`editorial-status-dot ${
                              user.isOnline ? 'online' : 'offline'
                            }`}
                          />
                        </span>
                        <span className="friends-row-meta">
                          <strong>{user.nickname}</strong>
                          <span
                            className={`friends-row-status font-mono ${
                              user.isOnline ? 'online' : ''
                            }`}
                          >
                            {user.isOnline
                              ? t.mpOnlineLabel
                              : t.mpOfflineLabel}
                          </span>
                        </span>
                      </button>

                      <div className="friends-row-actions">
                        <button
                          type="button"
                          className="btn-tactile btn-tactile-secondary sm"
                          onClick={() => onViewProfile(user.id)}
                        >
                          <UserIcon size={13} strokeWidth={2} />
                          <span>{t.friendsViewProfileBtn}</span>
                        </button>

                        {user.friendshipStatus === 'ACCEPTED' ? (
                          <span className="friends-state-stamp accepted font-mono">
                            <UserCheck size={12} strokeWidth={2} />
                            <span>{t.friendsAlreadyBadge}</span>
                          </span>
                        ) : user.friendshipStatus === 'PENDING_OUTGOING' ? (
                          <span className="friends-state-stamp pending font-mono">
                            <Clock size={12} strokeWidth={2} />
                            <span>{t.friendsPendingBadge}</span>
                          </span>
                        ) : user.friendshipStatus === 'PENDING_INCOMING' &&
                          user.requestId ? (
                          <button
                            type="button"
                            className="btn-tactile btn-tactile-primary sm"
                            disabled={busyId === user.requestId}
                            onClick={() =>
                              void handleAccept(user.requestId!, user.id)
                            }
                          >
                            <Check size={13} strokeWidth={2} />
                            <span>{t.friendsAcceptBtn}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn-tactile btn-tactile-primary sm"
                            disabled={busyId === user.id}
                            onClick={() => void handleSendRequest(user.id)}
                          >
                            <UserPlus size={13} strokeWidth={2} />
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
