import { useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  FileText,
  Image as ImageIcon,
  Link2,
  Loader2,
  LogOut,
  Play,
  Send,
  Settings2,
  User as UserIcon,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react';
import { GameLanguageSwitcher } from './GameLanguageSwitcher';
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

export function MultiplayerLobby({
  onViewProfile,
  onLeftLobby,
}: MultiplayerLobbyProps) {
  const { user } = useAuth();
  const { t } = useLanguage();
  const {
    lobby,
    isRoundLoading,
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
  const [actionError, setActionError] = useState<string | null>(null);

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
    setActionError(null);
    const res = await updateSettings(patch);
    if (!res.ok) {
      setActionError(mapMultiplayerError(res.error, t));
    }
  };

  const handleStart = async () => {
    if (!isHost || isStarting) return;
    setActionError(null);
    setIsStarting(true);
    try {
      const res = await startGame();
      if (!res.ok) {
        setActionError(mapMultiplayerError(res.error, t));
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

  const categoryLabelMap: Record<ImageGameCategory, string> = {
    characters: t.imgCategoryCharacters,
    female: t.imgCategoryFemale,
    male: t.imgCategoryMale,
  };

  return (
    <div className="mp-lobby-shell">
      {/* Top Room Code Banner */}
      <section className="mp-lobby-header-card">
        <div className="mp-room-code-block">
          <span className="mp-room-code-label">{t.mpLobbyRoomCode}</span>
          <div className="mp-room-code-row">
            <strong className="mp-room-code-value">{lobby.code}</strong>
            <button
              type="button"
              className="mp-copy-btn"
              onClick={() => void handleCopyCode()}
            >
              {copiedCode ? <Check size={15} /> : <Copy size={15} />}
              <span>{copiedCode ? t.mpCopied : t.mpCopyCode}</span>
            </button>
            <button
              type="button"
              className="mp-copy-btn"
              onClick={() => void handleCopyLink()}
            >
              {copiedLink ? <Check size={15} /> : <Link2 size={15} />}
              <span>{copiedLink ? t.mpCopied : t.mpCopyLink}</span>
            </button>
          </div>
        </div>

        <div className="mp-lobby-header-actions">
          <GameLanguageSwitcher />

          <div className="mp-invite-popover-anchor">
            <button
              type="button"
              className="game-btn secondary compact"
              onClick={() => setInviteOpen((prev) => !prev)}
            >
              <UserPlus size={15} />
              <span>{t.mpInviteFriendsBtn}</span>
            </button>

            {inviteOpen && (
              <div className="mp-invite-popover">
                <div className="mp-invite-popover-header">
                  <strong>{t.mpInviteFriendsBtn}</strong>
                  <button
                    type="button"
                    className="modal-close-btn small"
                    aria-label={t.modalCloseBtn}
                    onClick={() => setInviteOpen(false)}
                  >
                    ×
                  </button>
                </div>

                {friendsOverview.friends.length === 0 ? (
                  <p className="friends-muted-note">{t.mpNoFriendsToInvite}</p>
                ) : (
                  <div className="mp-invite-friends-list">
                    {friendsOverview.friends.map((friend) => {
                      const alreadyInRoom = playerIdsInLobby.has(friend.id);
                      const wasInvited = Boolean(invitedMap[friend.id]);
                      return (
                        <div key={friend.id} className="mp-invite-friend-row">
                          <div className="mp-invite-friend-info">
                            <span
                              className={`presence-dot inline ${friend.isOnline ? 'online' : 'offline'}`}
                            />
                            <span className="mp-invite-friend-name">
                              {friend.nickname}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="friend-mini-btn primary"
                            disabled={alreadyInRoom || wasInvited}
                            onClick={() => void handleInviteFriend(friend.id)}
                          >
                            {wasInvited ? (
                              <>
                                <Check size={13} />
                                <span>{t.mpInvitedBtn}</span>
                              </>
                            ) : (
                              <>
                                <Send size={13} />
                                <span>{t.mpInviteBtn}</span>
                              </>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            className="game-btn danger compact"
            onClick={() => void handleLeave()}
          >
            <LogOut size={15} />
            <span>{t.mpLeaveLobbyBtn}</span>
          </button>
        </div>
      </section>

      {actionError && (
        <div className="auth-error-banner" role="alert">
          <span>{actionError}</span>
        </div>
      )}

      {isRoundLoading && (
        <div className="clue-loading-card">
          <Loader2 size={26} className="spin-icon" />
          <p>{t.mpPreparingRound}...</p>
        </div>
      )}

      <div className="mp-lobby-columns">
        {/* Left: Live Players List */}
        <section className="mp-panel-card">
          <div className="mp-panel-header">
            <h3>
              <Users size={18} />
              <span>
                {t.mpPlayersTitle} ({lobby.players.length}/
                {lobby.settings.maxPlayers})
              </span>
            </h3>
          </div>

          <div className="mp-players-list">
            {lobby.players.map((player) => {
              const isPlayerHost = player.userId === lobby.hostId;
              const isMe = player.userId === user.id;
              return (
                <div key={player.userId} className="mp-player-row">
                  <button
                    type="button"
                    className="friend-identity-btn"
                    onClick={() => onViewProfile(player.userId)}
                  >
                    <div className="friend-avatar-wrap">
                      {player.avatarUrl ? (
                        <img
                          src={player.avatarUrl}
                          alt={player.nickname}
                          className="friend-avatar-img"
                        />
                      ) : (
                        <div className="friend-avatar-fallback">
                          <UserIcon size={17} />
                        </div>
                      )}
                      <span
                        className={`presence-dot ${player.connected ? 'online' : 'offline'}`}
                      />
                    </div>
                    <div className="friend-meta">
                      <div className="mp-player-name-line">
                        <strong>{player.nickname}</strong>
                        {isMe && (
                          <span className="mp-role-pill you">{t.mpYouBadge}</span>
                        )}
                        {isPlayerHost && (
                          <span className="mp-role-pill host">
                            <Crown size={12} />
                            {t.mpHostBadge}
                          </span>
                        )}
                      </div>
                      <span
                        className={`friend-status-text ${player.connected ? 'online' : ''}`}
                      >
                        {player.connected
                          ? t.mpOnlineLabel
                          : t.mpReconnectingLabel}
                      </span>
                    </div>
                  </button>

                  {isHost && !isMe && (
                    <button
                      type="button"
                      className="friend-mini-btn danger"
                      title={t.mpKickBtn}
                      onClick={() => void kickPlayer(player.userId)}
                    >
                      <UserX size={14} />
                      <span>{t.mpKickBtn}</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Right: Lobby Rules Panel */}
        <section className="mp-panel-card">
          <div className="mp-panel-header">
            <div>
              <h3>
                <Settings2 size={18} />
                <span>{t.mpRulesTitle}</span>
              </h3>
              <p className="mp-panel-sub">
                {isHost ? t.mpRulesHostHint : t.mpRulesGuestHint}
              </p>
            </div>
          </div>

          <div className="mp-rules-stack">
            {/* Game Mode */}
            <div className="mp-field">
              <label className="mp-label">{t.mpModeLabel}</label>
              <div className="mp-mode-grid">
                {(
                  [
                    {
                      id: 'text',
                      label: t.mpModeText,
                      hint: t.mpModeTextHint,
                      icon: <FileText size={18} />,
                    },
                    {
                      id: 'image',
                      label: t.mpModeImage,
                      hint: t.mpModeImageHint,
                      icon: <ImageIcon size={18} />,
                    },
                  ] as Array<{
                    id: MultiplayerMode;
                    label: string;
                    hint: string;
                    icon: JSX.Element;
                  }>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={!isHost}
                    className={`mp-mode-card ${lobby.settings.mode === item.id ? 'active' : ''}`}
                    onClick={() =>
                      void handleSettingChange({
                        mode: item.id,
                        stepTimeSec: item.id === 'image' ? 10 : 15,
                      })
                    }
                  >
                    {item.icon}
                    <strong>{item.label}</strong>
                    <span>{item.hint}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Image Category */}
            {lobby.settings.mode === 'image' && (
              <div className="mp-field">
                <label className="mp-label">{t.mpImageCategoryLabel}</label>
                <div className="mp-pill-group">
                  {(['characters', 'female', 'male'] as ImageGameCategory[]).map(
                    (cat) => (
                      <button
                        key={cat}
                        type="button"
                        disabled={!isHost}
                        className={`mp-option-pill ${lobby.settings.imageCategory === cat ? 'active' : ''}`}
                        onClick={() =>
                          void handleSettingChange({ imageCategory: cat })
                        }
                      >
                        {categoryLabelMap[cat]}
                      </button>
                    ),
                  )}
                </div>
              </div>
            )}

            {/* Rounds */}
            <div className="mp-field">
              <label className="mp-label">{t.mpRoundsLabel}</label>
              <div className="mp-pill-group">
                {ROUNDS_OPTIONS.map((count) => (
                  <button
                    key={count}
                    type="button"
                    disabled={!isHost}
                    className={`mp-option-pill ${lobby.settings.roundsCount === count ? 'active' : ''}`}
                    onClick={() =>
                      void handleSettingChange({ roundsCount: count })
                    }
                  >
                    {count}
                  </button>
                ))}
              </div>
            </div>

            {/* Step Timer & Max Players */}
            <div className="mp-two-col">
              <div className="mp-field">
                <label className="mp-label">
                  {t.mpStepTimeLabel}:{' '}
                  <strong>
                    {lobby.settings.stepTimeSec}
                    {t.mpSecondsShort}
                  </strong>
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
                    className="profile-input compact"
                  />
                ) : (
                  <div className="mp-readonly-value">
                    {lobby.settings.stepTimeSec}
                    {t.mpSecondsShort}
                  </div>
                )}
              </div>

              <div className="mp-field">
                <label className="mp-label">
                  {t.mpMaxPlayersLabel}:{' '}
                  <strong>{lobby.settings.maxPlayers}</strong>
                </label>
                {isHost ? (
                  <input
                    type="range"
                    min={Math.max(2, lobby.players.length)}
                    max={10}
                    value={lobby.settings.maxPlayers}
                    onChange={(e) =>
                      void handleSettingChange({
                        maxPlayers: Number(e.target.value),
                      })
                    }
                    className="mp-range"
                  />
                ) : (
                  <div className="mp-readonly-value">
                    {lobby.settings.maxPlayers}
                  </div>
                )}
              </div>
            </div>

            {/* Clue Language */}
            {lobby.settings.mode === 'text' && (
              <div className="mp-field">
                <label className="mp-label">{t.mpClueLangLabel}</label>
                <div className="mp-pill-group">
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
                      className={`mp-option-pill ${lobby.settings.language === item.code ? 'active' : ''}`}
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

          <div className="mp-lobby-footer-cta">
            {isHost ? (
              <button
                type="button"
                className="game-btn primary mp-start-btn"
                disabled={isStarting || isRoundLoading}
                onClick={() => void handleStart()}
              >
                {isStarting || isRoundLoading ? (
                  <Loader2 size={18} className="spin-icon" />
                ) : (
                  <Play size={18} />
                )}
                <span>{t.mpStartGameBtn}</span>
              </button>
            ) : (
              <div className="mp-waiting-host-pill">
                <Loader2 size={16} className="spin-icon" />
                <span>{t.mpWaitingForHost}</span>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
