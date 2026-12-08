import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AppLanguage, useLanguage } from '../context/LanguageContext';

const LANG_OPTIONS: Array<{
  code: AppLanguage;
  label: string;
  nativeName: string;
}> = [
  { code: 'uk', label: 'UA', nativeName: 'Українська' },
  { code: 'en', label: 'EN', nativeName: 'English' },
  { code: 'ru', label: 'RU', nativeName: 'Русский' },
];

interface GameLanguageSwitcherProps {
  disabled?: boolean;
  open?: boolean;
  onOpenChange?: (nextOpen: boolean) => void;
}

export function GameLanguageSwitcher({
  disabled = false,
  open: controlledOpen,
  onOpenChange,
}: GameLanguageSwitcherProps) {
  const { user, updateProfile } = useAuth();
  const { lang, setLang, t } = useLanguage();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const isControlled = controlledOpen !== undefined;
  const isOpen = isControlled ? controlledOpen : uncontrolledOpen;

  const setOpen = (next: boolean) => {
    if (!isControlled) {
      setUncontrolledOpen(next);
    }
    onOpenChange?.(next);
  };

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const currentOption =
    LANG_OPTIONS.find((opt) => opt.code === lang) ?? LANG_OPTIONS[0];

  const handleSelect = (code: AppLanguage) => {
    setOpen(false);
    if (code === lang || disabled) return;
    setLang(code);
    if (user) {
      void updateProfile({ lang: code }).catch(() => undefined);
    }
  };

  return (
    <div className="nav-popover-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`header-lang-pill ${isOpen ? 'open' : ''}`}
        disabled={disabled}
        aria-label={`${t.navLanguageAria}: ${currentOption.nativeName}`}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        title={currentOption.nativeName}
        onClick={() => setOpen(!isOpen)}
      >
        <span className="header-lang-code font-mono">
          {currentOption.label}
        </span>
        <ChevronDown
          size={12}
          strokeWidth={2}
          className={`nav-chevron ${isOpen ? 'rotated' : ''}`}
          aria-hidden="true"
        />
      </button>

      {isOpen && (
        <div
          className="header-dropdown-popover header-lang-popover"
          role="menu"
          aria-label={t.navLanguageAria}
        >
          {LANG_OPTIONS.map((option) => {
            const isActive = option.code === lang;
            return (
              <button
                key={option.code}
                type="button"
                role="menuitemradio"
                aria-checked={isActive}
                className={`header-dropdown-item ${isActive ? 'active' : ''}`}
                onClick={() => handleSelect(option.code)}
              >
                <span className="header-lang-item-code font-mono">
                  {option.label}
                </span>
                <span className="header-lang-item-name">
                  {option.nativeName}
                </span>
                {isActive && (
                  <Check
                    size={13}
                    strokeWidth={2.2}
                    className="header-dropdown-check"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
