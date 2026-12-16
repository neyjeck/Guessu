import { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Crown,
  Disc3,
  FileText,
  Image as ImageIcon,
  Link2,
  Loader2,
  LogOut,
  MessageSquareQuote,
  Play,
  Send,
  Settings2,
  User as UserIcon,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react';
import { resolveBackendUrl } from '../api/client';
import { mapMultiplayerError } from './PlayTogetherModal';
import { useAuth } from '../context/AuthContext';
import { AppLanguage, useLanguage } from '../context/LanguageContext';
import {
  MultiplayerMode,
  useMultiplayer,
} from '../context/MultiplayerContext';
import type { ImageGameCategory } from '../pages/ImageGameTest';

interface MultiplayerLobbyProps {
  onViewProfile: (userId: string) => void;
  onLeftLobby: () => void;
}

const ROUNDS_OPTIONS = [3, 5, 10, 15, 20];
const MAX_PLAYERS_OPTIONS = [2, 4, 6, 8, 10];

export function MultiplayerLobby({
  onViewProfile,
  onLeftLobby,
}: MultiplayerLobbyProps) {
  const { user } = useAuth();
  const { t } = useLanguage();
  const {
    lobby,
    isRoundLoading,
    roundLoadingInfo,
    friendsOverview,
    updateSettings,
    inviteFriend,
    kickPlayer,
    startGame,
    leaveLobby,
  } = useMultiplayer();

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [invitedMap, setInvitedMap] = useState<Record<string, boolean>>({});
  const [isStarting, setIsStarting] = useState(false);
  const [actionErrorCode, setActionErrorCode] = useState<string | null>(null);
  const actionError = actionErrorCode
    ? mapMultiplayerError(actionErrorCode, t)
    : null;

  if (!lobby || !user) return null;

  const isHost = lobby.hostId === user.id;
  const inviteUrl = `${window.location.origin}/?lobby=${lobby.code}`;

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(lobby.code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Ignore clipboard error
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Ignore clipboard error
    }
  };

  const handleInviteFriend = async (friendId: string) => {
    const res = await inviteFriend(friendId);
    if (res.ok) {
      setInvitedMap((prev) => ({ ...prev, [friendId]: true }));
      window.setTimeout(() => {
        setInvitedMap((prev) => {
          const next = { ...prev };
          delete next[friendId];
          return next;
        });
      }, 4000);
    }
  };

  const handleSettingChange = async (
    patch: Parameters<typeof updateSettings>[0],
  ) => {
    if (!isHost) return;
    setActionErrorCode(null);
    const res = await updateSettings(patch);
    if (!res.ok) {
      setActionErrorCode(res.error ?? 'GENERIC');
    }
  };

  const handleStart = async () => {
    if (!isHost || isStarting) return;
    setActionErrorCode(null);
    setIsStarting(true);
    try {
      const res = await startGame();
      if (!res.ok) {
        setActionErrorCode(res.error ?? 'GENERIC');
      }
    } finally {
      setIsStarting(false);
    }
  };

  const handleLeave = async () => {
    await leaveLobby();
    onLeftLobby();
  };

  const playerIdsInLobby = new Set(lobby.players.map((p) => p.userId));
  const onlineFriendsCount = friendsOverview.friends.filter(
    (f) => f.isOnline,
  ).length;

  const categoryLabelMap: Record<ImageGameCategory, string> = {
    characters: t.imgCategoryCharacters,
    female: t.imgCategoryFemale,
    male: t.imgCategoryMale,
  };

  return (
    <section
      className="mp-lobby-editorial kinetic-mp-lobby"
      data-hue-mode="multiplayer"
      aria-label={t.navLobby}
    >
      {/* Full-Width Kinetic Game Header Banner with Room Code Ticket */}
      <header className="game-header-banner mp-lobby-banner">
        <div className="game-header-banner-main">
          <div className="game-header-banner-left mp-ticket-banner-left">
            <span className="game-header-banner-icon" aria-hidden="true">
              <Users size={20} strokeWidth={2} />
            </span>
            <div className="mp-ticket-pass">
              <span className="mp-ticket-prefix font-mono">
                {t.mpLobbyTicketKicker}
              </span>
              <div className="mp-ticket-code-well">
                <strong className="mp-ticket-code font-mono">
                  {lobby.code}
                </strong>
              </div>
            </div>
          </div>

          <div className="mp-ticket-actions">
            <button
              type="button"
              className="btn-tactile btn-tactile-secondary sm"
              onClick={() => void handleCopyCode()}
            >
              {copiedCode ? (
                <Check size={14} strokeWidth={2} />
              ) : (
                <Copy size={14} strokeWidth={2} />
              )}
              <span>{copiedCode ? t.mpCopied : t.mpCopyCode}</span>
            </button>

            <button
              type="button"
              className="btn-tactile btn-tactile-secondary sm"
              onClick={() => void handleCopyLink()}
            >
              {copiedLink ? (
                <Check size={14} strokeWidth={2} />
              ) : (
                <Link2 size={14} strokeWidth={2} />
              )}
              <span>{copiedLink ? t.mpCopied : t.mpCopyLink}</span>
            </button>

            <button
              type="button"
              className="btn-tactile btn-tactile-ghost sm danger"
              onClick={() => void handleLeave()}
            >
              <LogOut size={14} strokeWidth={2} />
              <span>{t.mpLeaveLobbyBtn}</span>
            </button>
          </div>
        </div>
      </header>

      {actionError && (
        <div className="editorial-error-box" role="alert">
          <span>{actionError}</span>
        </div>
      )}

      {isRoundLoading && (
        <div className="editorial-loading-bar" role="status">
          <Loader2 size={18} strokeWidth={1.75} className="spin-icon" />
          <span className="font-mono">
            {roundLoadingInfo?.mode === 'opening'
              ? t.mpOpeningPreloadSub
              : `${t.mpPreparingRound}...`}
          </span>
          {roundLoadingInfo?.preloadAudioUrl && (
            <audio
              preload="auto"
              src={resolveBackendUrl(roundLoadingInfo.preloadAudioUrl)}
              style={{ display: 'none' }}
              aria-hidden="true"
            />
          )}
        </div>
      )}

      {/* Two-Column Editorial Workspace */}
      <div className="mp-lobby-grid">
        {/* LEFT COLUMN: Live Players Roster + Collapsible Invite Friends */}
        <div className="mp-lobby-col">
          <section className="editorial-panel">
            <div className="editorial-panel-head">
              <div>
                <span className="editorial-kicker font-mono">
                  01 // {t.mpLobbyRosterKicker}
                </span>
                <h3 className="editorial-panel-title">
                  <Users size={16} strokeWidth={1.75} />
                  <span>{t.mpPlayersTitle}</span>
                </h3>
              </div>
              <span className="editorial-count-stamp font-mono">
                {lobby.players.length}/{lobby.settings.maxPlayers}
              </span>
            </div>

            <div className="mp-roster-list">
              {lobby.players.map((player, idx) => {
                const isPlayerHost = player.userId === lobby.hostId;
                const isMe = player.userId === user.id;
                const slotNum = String(idx + 1).padStart(2, '0');
                return (
                  <div
                    key={player.userId}
                    className={`mp-roster-row ${isPlayerHost ? 'is-host' : ''} ${isMe ? 'is-me' : ''}`}
                  >
                    <button
                      type="button"
                      className="mp-roster-identity"
                      onClick={() => onViewProfile(player.userId)}
                    >
                      <span className="mp-slot-index font-mono">
                        #{slotNum}
                      </span>
                      <span className="editorial-avatar-wrap">
                        <span className="editorial-avatar-box sm">
                          {player.avatarUrl ? (
                            <img
                              src={player.avatarUrl}
                              alt={player.nickname}
                              className="editorial-avatar-img"
                            />
                          ) : (
                            <UserIcon size={15} strokeWidth={1.75} />
                          )}
                        </span>
                        <span
                          className={`editorial-status-dot ${
                            player.connected ? 'online' : 'offline'
                          }`}
                        />
                      </span>

                      <span className="mp-roster-meta">
                        <span className="mp-roster-name-line">
                          <strong>{player.nickname}</strong>
                          {isPlayerHost && (
                            <span className="editorial-host-stamp mp-host-crown-badge font-mono">
                              <Crown size={11} strokeWidth={2.2} />
                              <span>{t.mpHostBadge.toUpperCase()}</span>
                            </span>
                          )}
                          {isMe && (
                            <span className="editorial-you-stamp font-mono">
                              {t.mpYouBadge}
                            </span>
                          )}
                        </span>
                        <span
                          className={`mp-roster-status font-mono ${
                            player.connected ? 'online' : ''
                          }`}
                        >
                          {player.connected
                            ? t.mpOnlineLabel
                            : t.mpReconnectingLabel}
                        </span>
                      </span>
                    </button>

                    <div className="mp-roster-row-right">
                      {isMe && typeof user.rating === 'number' && (
                        <span className="stat-pill mp-roster-rating-pill">
                          <span className="stat-pill-value">{user.rating}</span>
                        </span>
                      )}
                      {isHost && !isMe && (
                        <button
                          type="button"
                          className="btn-tactile btn-tactile-ghost sm danger"
                          title={t.mpKickBtn}
                          onClick={() => void kickPlayer(player.userId)}
                        >
                          <UserX size={13} strokeWidth={2} />
                          <span>{t.mpKickBtn}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Collapsible Invite Friends Drawer */}
            <div className="mp-invite-collapsible">
              <button
                type="button"
                className="mp-invite-toggle"
                aria-expanded={inviteOpen}
                onClick={() => setInviteOpen((prev) => !prev)}
              >
                <span className="mp-invite-toggle-left">
                  <UserPlus size={15} strokeWidth={1.75} />
                  <span>{t.mpInviteFriendsBtn}</span>
                  <span className="mp-invite-count font-mono">
                    {onlineFriendsCount}/{friendsOverview.friends.length}
                  </span>
                </span>
                {inviteOpen ? (
                  <ChevronUp size={15} strokeWidth={1.75} />
                ) : (
                  <ChevronDown size={15} strokeWidth={1.75} />
                )}
              </button>

              {inviteOpen && (
                <div className="mp-invite-drawer-body">
                  {friendsOverview.friends.length === 0 ? (
                    <p className="editorial-muted-note">
                      {t.mpNoFriendsToInvite}
                    </p>
                  ) : (
                    <div className="mp-invite-rows">
                      {friendsOverview.friends.map((friend) => {
                        const alreadyInRoom = playerIdsInLobby.has(friend.id);
                        const wasInvited = Boolean(invitedMap[friend.id]);
                        return (
                          <div key={friend.id} className="mp-invite-row">
                            <button
                              type="button"
                              className="mp-invite-friend-btn"
                              onClick={() => onViewProfile(friend.id)}
                            >
                              <span
                                className={`editorial-status-dot inline ${
                                  friend.isOnline ? 'online' : 'offline'
                                }`}
                              />
                              <span className="mp-invite-friend-nick">
                                {friend.nickname}
                              </span>
                            </button>

                            {alreadyInRoom ? (
                              <span className="editorial-you-stamp font-mono">
                                {t.mpLobbyAlreadyInRoom}
                              </span>
                            ) : (
                              <button
                                type="button"
                                className="btn-tactile btn-tactile-secondary sm"
                                disabled={wasInvited}
                                onClick={() =>
                                  void handleInviteFriend(friend.id)
                                }
                              >
                                {wasInvited ? (
                                  <>
                                    <Check size={12} strokeWidth={2} />
                                    <span>{t.mpInvitedBtn}</span>
                                  </>
                                ) : (
                                  <>
                                    <Send size={12} strokeWidth={2} />
                                    <span>{t.mpInviteBtn}</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN: Rules Manifesto + Single Vermilion CTA */}
        <div className="mp-lobby-col">
          <section className="editorial-panel">
            <div className="editorial-panel-head">
              <div>
                <span className="editorial-kicker font-mono">
                  02 // {t.mpLobbyManifestoKicker}
                </span>
                <h3 className="editorial-panel-title">
                  <Settings2 size={16} strokeWidth={1.75} />
                  <span>{t.mpRulesTitle}</span>
                </h3>
                <p className="editorial-panel-sub">
                  {isHost ? t.mpRulesHostHint : t.mpRulesGuestHint}
                </p>
              </div>
            </div>

            <div className="editorial-panel-body editorial-form-stack">
              {/* Game Mode */}
              <div className="editorial-field">
                <label className="editorial-field-label font-mono">
                  {t.mpModeLabel}
                </label>
                <div className="editorial-mode-grid four-cols">
                  {(
                    [
                      {
                        id: 'text',
                        label: t.mpModeText,
                        hint: t.mpModeTextHint,
                        icon: <FileText size={16} strokeWidth={1.75} />,
                      },
                      {
                        id: 'image',
                        label: t.mpModeImage,
                        hint: t.mpModeImageHint,
                        icon: <ImageIcon size={16} strokeWidth={1.75} />,
                      },
                      {
                        id: 'opening',
                        label: t.mpModeOpening,
                        hint: t.mpModeOpeningHint,
                        icon: <Disc3 size={16} strokeWidth={1.75} />,
                      },
                      {
                        id: 'comments',
                        label: t.mpModeComments,
                        hint: t.mpModeCommentsHint,
                        badge: t.cmLangPill,
                        icon: <MessageSquareQuote size={16} strokeWidth={1.75} />,
                      },
                    ] as Array<{
                      id: MultiplayerMode;
                      label: string;
                      hint: string;
                      badge?: string;
                      icon: JSX.Element;
                    }>
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      disabled={!isHost}
                      className={`editorial-mode-option ${
                        lobby.settings.mode === item.id ? 'active' : ''
                      }`}
                      onClick={() =>
                        void handleSettingChange({
                          mode: item.id,
                          stepTimeSec:
                            item.id === 'image'
                              ? 10
                              : item.id === 'opening'
                                ? 12
                                : item.id === 'comments'
                                  ? 14
                                  : 15,
                        })
                      }
                    >
                      <div className="editorial-mode-head">
                        {item.icon}
                        <strong>{item.label}</strong>
                        {item.badge && (
                          <span
                            className="cm-lang-pill xs font-mono"
                            title={t.cmLangTooltip}
                          >
                            {item.badge}
                          </span>
                        )}
                      </div>
                      <span className="font-mono">{item.hint}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Image Category */}
              {lobby.settings.mode === 'image' && (
                <div className="editorial-field">
                  <label className="editorial-field-label font-mono">
                    {t.mpImageCategoryLabel}
                  </label>
                  <div className="editorial-segmented-group">
                    {(
                      ['characters', 'female', 'male'] as ImageGameCategory[]
                    ).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        disabled={!isHost}
                        className={`editorial-seg-btn ${
                          lobby.settings.imageCategory === cat ? 'active' : ''
                        }`}
                        onClick={() =>
                          void handleSettingChange({ imageCategory: cat })
                        }
                      >
                        {categoryLabelMap[cat]}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Rounds */}
              <div className="editorial-field">
                <label className="editorial-field-label font-mono">
                  {t.mpRoundsLabel}
                </label>
                <div className="editorial-segmented-group">
                  {ROUNDS_OPTIONS.map((count) => (
                    <button
                      key={count}
                      type="button"
                      disabled={!isHost}
                      className={`editorial-seg-btn font-mono ${
                        lobby.settings.roundsCount === count ? 'active' : ''
                      }`}
                      onClick={() =>
                        void handleSettingChange({ roundsCount: count })
                      }
                    >
                      {count}
                    </button>
                  ))}
                </div>
              </div>

              {/* Max Players + Step Time */}
              <div className="editorial-field-split">
                <div className="editorial-field">
                  <label className="editorial-field-label font-mono">
                    {t.mpMaxPlayersLabel}
                  </label>
                  <div className="editorial-segmented-group">
                    {MAX_PLAYERS_OPTIONS.map((count) => (
                      <button
                        key={count}
                        type="button"
                        disabled={!isHost || count < lobby.players.length}
                        className={`editorial-seg-btn font-mono ${
                          lobby.settings.maxPlayers === count ? 'active' : ''
                        }`}
                        onClick={() =>
                          void handleSettingChange({ maxPlayers: count })
                        }
                      >
                        {count}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="editorial-field compact-col">
                  <label className="editorial-field-label font-mono">
                    {t.mpStepTimeLabel}
                  </label>
                  {isHost ? (
                    <input
                      type="number"
                      min={5}
                      max={60}
                      value={lobby.settings.stepTimeSec}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isFinite(val) && val >= 5 && val <= 60) {
                          void handleSettingChange({ stepTimeSec: val });
                        }
                      }}
                      className="editorial-input font-mono"
                    />
                  ) : (
                    <div className="editorial-readonly-cell font-mono">
                      {lobby.settings.stepTimeSec}
                      {t.mpSecondsShort}
                    </div>
                  )}
                </div>
              </div>

              {/* Clue Generation Language (strictly for lobby text clues) */}
              {lobby.settings.mode === 'text' && (
                <div className="editorial-field">
                  <div className="editorial-label-with-hint">
                    <label className="editorial-field-label font-mono">
                      {t.mpClueLangLabel}
                    </label>
                    <span className="editorial-field-hint">
                      {t.mpClueLangHint}
                    </span>
                  </div>
                  <div className="editorial-segmented-group">
                    {(
                      [
                        { code: 'uk', label: 'UA' },
                        { code: 'en', label: 'EN' },
                        { code: 'ru', label: 'RU' },
                      ] as Array<{ code: AppLanguage; label: string }>
                    ).map((item) => (
                      <button
                        key={item.code}
                        type="button"
                        disabled={!isHost}
                        className={`editorial-seg-btn font-mono ${
                          lobby.settings.language === item.code ? 'active' : ''
                        }`}
                        onClick={() =>
                          void handleSettingChange({ language: item.code })
                        }
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Footer CTA: Prominent Host Start Match Tactile Button */}
            <div className="editorial-panel-foot">
              {isHost ? (
                <button
                  type="button"
                  className="btn-tactile btn-tactile-primary lg full-width"
                  disabled={isStarting || isRoundLoading}
                  onClick={() => void handleStart()}
                >
                  {isStarting || isRoundLoading ? (
                    <Loader2 size={17} strokeWidth={2} className="spin-icon" />
                  ) : (
                    <Play size={17} strokeWidth={2} />
                  )}
                  <span>{t.mpStartGameBtn}</span>
                </button>
              ) : (
                <div className="mp-waiting-bar font-mono">
                  <Loader2 size={15} strokeWidth={1.75} className="spin-icon" />
                  <span>{t.mpWaitingForHost}</span>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </section>
  );
}
