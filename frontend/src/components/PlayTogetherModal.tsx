import { FormEvent, useEffect, useState } from 'react';
import {
  Disc3,
  FileText,
  Image as ImageIcon,
  Loader2,
  LogIn,
  MessageSquareQuote,
  PlusCircle,
  Users,
  X,
} from 'lucide-react';
import {
  AppLanguage,
  TranslationDictionary,
  useLanguage,
} from '../context/LanguageContext';
import {
  MultiplayerMode,
  useMultiplayer,
} from '../context/MultiplayerContext';
import type { ImageGameCategory } from '../pages/ImageGameTest';

export function mapMultiplayerError(
  code: string | undefined,
  t: TranslationDictionary,
): string {
  switch (code) {
    case 'INVALID_LOBBY_CODE':
      return t.mpErrInvalidCode;
    case 'LOBBY_NOT_FOUND':
      return t.mpErrLobbyNotFound;
    case 'LOBBY_FULL':
      return t.mpErrLobbyFull;
    case 'GAME_ALREADY_STARTED':
      return t.mpErrGameAlreadyStarted;
    case 'GUESS_COOLDOWN':
      return t.mpErrGuessCooldown;
    case 'KICKED_FROM_LOBBY':
      return t.mpErrKicked;
    case 'ROUND_GENERATION_FAILED':
      return t.mpErrRoundFailed;
    case 'SOCKET_DISCONNECTED':
      return t.mpErrDisconnected;
    case 'ONLY_HOST_CAN_START':
    case 'ONLY_HOST_CAN_UPDATE_SETTINGS':
    case 'ONLY_HOST_CAN_KICK':
    case 'ONLY_HOST_CAN_ADVANCE':
    case 'ONLY_HOST_CAN_RESET':
      return t.mpErrHostOnly;
    case 'ROUND_NOT_ACTIVE':
      return t.mpErrRoundNotActive;
    case 'ALREADY_SOLVED_ROUND':
      return t.mpErrAlreadySolved;
    default:
      return t.mpErrGeneric;
  }
}

interface PlayTogetherModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLobbyEntered: () => void;
}

const ROUNDS_OPTIONS = [3, 5, 10, 15, 20];
const MAX_PLAYERS_OPTIONS = [2, 4, 6, 8, 10];

export function PlayTogetherModal({
  isOpen,
  onClose,
  onLobbyEntered,
}: PlayTogetherModalProps) {
  const { lang, t } = useLanguage();
  const { isConnected, createLobby, joinLobby } = useMultiplayer();

  const [tab, setTab] = useState<'create' | 'join'>('create');
  const [mode, setMode] = useState<MultiplayerMode>('text');
  const [imageCategory, setImageCategory] =
    useState<ImageGameCategory>('characters');
  const [roundsCount, setRoundsCount] = useState<number>(5);
  const [maxPlayers, setMaxPlayers] = useState<number>(8);
  const [stepTimeSec, setStepTimeSec] = useState<number>(15);
  const [clueLang, setClueLang] = useState<AppLanguage>(lang);
  const [joinCode, setJoinCode] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const error = errorCode ? mapMultiplayerError(errorCode, t) : null;

  useEffect(() => {
    setClueLang(lang);
  }, [lang]);

  useEffect(() => {
    if (isOpen) {
      setErrorCode(null);
      setClueLang(lang);
    }
  }, [isOpen, lang]);

  if (!isOpen) return null;

  const handleModeChange = (nextMode: MultiplayerMode) => {
    setMode(nextMode);
    setStepTimeSec(
      nextMode === 'image'
        ? 10
        : nextMode === 'opening'
          ? 12
          : nextMode === 'comments'
            ? 14
            : 15,
    );
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setErrorCode(null);
    setIsSubmitting(true);
    try {
      const res = await createLobby({
        mode,
        imageCategory,
        roundsCount,
        stepTimeSec,
        maxPlayers,
        language: clueLang,
      });
      if (!res.ok) {
        setErrorCode(res.error ?? 'GENERIC');
        return;
      }
      onClose();
      onLobbyEntered();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.trim().toUpperCase();
    if (cleaned.length !== 6) {
      setErrorCode('INVALID_LOBBY_CODE');
      return;
    }

    setErrorCode(null);
    setIsSubmitting(true);
    try {
      const res = await joinLobby(cleaned);
      if (!res.ok) {
        setErrorCode(res.error ?? 'GENERIC');
        return;
      }
      setJoinCode('');
      onClose();
      onLobbyEntered();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="editorial-modal-backdrop sheet-mobile"
      data-hue-mode="multiplayer"
      onClick={onClose}
    >
      <div
        className="editorial-modal-dialog mp-play-dialog kinetic-tournament-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mp-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Tournament Header */}
        <div className="editorial-modal-head mp-tournament-head">
          <div className="mp-tournament-head-left">
            <span className="game-header-banner-icon compact" aria-hidden="true">
              <Users size={19} strokeWidth={2} />
            </span>
            <div className="editorial-modal-title-group">
              <span className="editorial-kicker font-mono">
                {t.mpModalKicker}
              </span>
              <h2 id="mp-modal-title" className="editorial-modal-title">
                <span>{t.mpModalTitle}</span>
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

        {/* Clean Tab Bar */}
        <div className="editorial-tab-bar" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'create'}
            className={`editorial-tab-btn ${tab === 'create' ? 'active' : ''}`}
            onClick={() => {
              setTab('create');
              setErrorCode(null);
            }}
          >
            <PlusCircle size={15} strokeWidth={1.75} />
            <span>{t.mpTabCreate}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'join'}
            className={`editorial-tab-btn ${tab === 'join' ? 'active' : ''}`}
            onClick={() => {
              setTab('join');
              setErrorCode(null);
            }}
          >
            <LogIn size={15} strokeWidth={1.75} />
            <span>{t.mpTabJoin}</span>
          </button>
        </div>

        <div className="editorial-modal-body">
          {!isConnected && (
            <div className="editorial-notice-row">
              <Loader2 size={14} strokeWidth={1.75} className="spin-icon" />
              <span>{t.mpConnectingSocket}</span>
            </div>
          )}

          {error && (
            <div className="editorial-error-box" role="alert">
              <span>{error}</span>
            </div>
          )}

          {tab === 'create' ? (
            <form
              className="editorial-form-stack"
              onSubmit={(e) => void handleCreate(e)}
            >
              {/* Mode Segmented Selector */}
              <div className="editorial-field">
                <label className="editorial-field-label font-mono">
                  {t.mpModeLabel}
                </label>
                <div className="editorial-mode-grid four-cols">
                  <button
                    type="button"
                    className={`editorial-mode-option ${mode === 'text' ? 'active' : ''}`}
                    onClick={() => handleModeChange('text')}
                  >
                    <div className="editorial-mode-head">
                      <FileText size={16} strokeWidth={1.75} />
                      <strong>{t.mpModeText}</strong>
                    </div>
                    <span className="font-mono">{t.mpModeTextHint}</span>
                  </button>
                  <button
                    type="button"
                    className={`editorial-mode-option ${mode === 'image' ? 'active' : ''}`}
                    onClick={() => handleModeChange('image')}
                  >
                    <div className="editorial-mode-head">
                      <ImageIcon size={16} strokeWidth={1.75} />
                      <strong>{t.mpModeImage}</strong>
                    </div>
                    <span className="font-mono">{t.mpModeImageHint}</span>
                  </button>
                  <button
                    type="button"
                    className={`editorial-mode-option ${mode === 'opening' ? 'active' : ''}`}
                    onClick={() => handleModeChange('opening')}
                  >
                    <div className="editorial-mode-head">
                      <Disc3 size={16} strokeWidth={1.75} />
                      <strong>{t.mpModeOpening}</strong>
                    </div>
                    <span className="font-mono">{t.mpModeOpeningHint}</span>
                  </button>
                  <button
                    type="button"
                    className={`editorial-mode-option ${mode === 'comments' ? 'active' : ''}`}
                    onClick={() => handleModeChange('comments')}
                  >
                    <div className="editorial-mode-head">
                      <MessageSquareQuote size={16} strokeWidth={1.75} />
                      <strong>{t.mpModeComments}</strong>
                      <span
                        className="cm-lang-pill xs font-mono"
                        title={t.cmLangTooltip}
                      >
                        {t.cmLangPill}
                      </span>
                    </div>
                    <span className="font-mono">{t.mpModeCommentsHint}</span>
                  </button>
                </div>
              </div>

              {/* Image Category Segmented Control */}
              {mode === 'image' && (
                <div className="editorial-field">
                  <label className="editorial-field-label font-mono">
                    {t.mpImageCategoryLabel}
                  </label>
                  <div className="editorial-segmented-group">
                    {(
                      [
                        { id: 'characters', label: t.imgCategoryCharacters },
                        { id: 'female', label: t.imgCategoryFemale },
                        { id: 'male', label: t.imgCategoryMale },
                      ] as Array<{ id: ImageGameCategory; label: string }>
                    ).map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        className={`editorial-seg-btn ${imageCategory === cat.id ? 'active' : ''}`}
                        onClick={() => setImageCategory(cat.id)}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Rounds Segmented Control */}
              <div className="editorial-field">
                <label className="editorial-field-label font-mono">
                  {t.mpRoundsLabel}
                </label>
                <div className="editorial-segmented-group">
                  {ROUNDS_OPTIONS.map((count) => (
                    <button
                      key={count}
                      type="button"
                      className={`editorial-seg-btn font-mono ${roundsCount === count ? 'active' : ''}`}
                      onClick={() => setRoundsCount(count)}
                    >
                      {count}
                    </button>
                  ))}
                </div>
              </div>

              {/* Max Players + Step Timer */}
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
                        className={`editorial-seg-btn font-mono ${maxPlayers === count ? 'active' : ''}`}
                        onClick={() => setMaxPlayers(count)}
                      >
                        {count}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="editorial-field compact-col">
                  <label
                    className="editorial-field-label font-mono"
                    htmlFor="mp-step-time"
                  >
                    {t.mpStepTimeLabel}
                  </label>
                  <input
                    id="mp-step-time"
                    type="number"
                    min={5}
                    max={60}
                    value={stepTimeSec}
                    onChange={(e) =>
                      setStepTimeSec(
                        Math.min(60, Math.max(5, Number(e.target.value) || 10)),
                      )
                    }
                    className="editorial-input font-mono"
                  />
                </div>
              </div>

              {/* Clue Generation Language (strictly for lobby clues, not UI language) */}
              {mode === 'text' && (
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
                        className={`editorial-seg-btn font-mono ${clueLang === item.code ? 'active' : ''}`}
                        onClick={() => setClueLang(item.code)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="submit"
                className="btn-tactile btn-tactile-primary lg full-width"
                disabled={!isConnected || isSubmitting}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 size={16} strokeWidth={2} className="spin-icon" />
                    <span>{t.mpCreatingBtn}</span>
                  </>
                ) : (
                  <>
                    <PlusCircle size={16} strokeWidth={2} />
                    <span>{t.mpCreateBtn}</span>
                  </>
                )}
              </button>
            </form>
          ) : (
            <form
              className="editorial-form-stack"
              onSubmit={(e) => void handleJoin(e)}
            >
              <div className="editorial-field">
                <label
                  className="editorial-field-label font-mono"
                  htmlFor="mp-join-code"
                >
                  {t.mpCodeLabel}
                </label>
                <input
                  id="mp-join-code"
                  type="text"
                  autoFocus
                  maxLength={6}
                  value={joinCode}
                  onChange={(e) =>
                    setJoinCode(
                      e.target.value
                        .toUpperCase()
                        .replace(/[^A-Z0-9]/g, '')
                        .slice(0, 6),
                    )
                  }
                  placeholder={t.mpCodePlaceholder}
                  className="editorial-code-input font-mono"
                />
              </div>

              <button
                type="submit"
                className="btn-tactile btn-tactile-primary lg full-width"
                disabled={
                  !isConnected || isSubmitting || joinCode.trim().length < 6
                }
              >
                {isSubmitting ? (
                  <>
                    <Loader2 size={16} strokeWidth={2} className="spin-icon" />
                    <span>{t.mpJoiningBtn}</span>
                  </>
                ) : (
                  <>
                    <LogIn size={16} strokeWidth={2} />
                    <span>{t.mpJoinBtn}</span>
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
