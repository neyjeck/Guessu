import { Fragment } from 'react';
import { useAuth } from '../context/AuthContext';
import { AppLanguage, useLanguage } from '../context/LanguageContext';

const LANG_OPTIONS: Array<{ code: AppLanguage; label: string; title: string }> =
  [
    { code: 'uk', label: 'UA', title: 'Українська' },
    { code: 'en', label: 'EN', title: 'English' },
    { code: 'ru', label: 'RU', title: 'Русский' },
  ];

interface GameLanguageSwitcherProps {
  disabled?: boolean;
}

export function GameLanguageSwitcher({
  disabled = false,
}: GameLanguageSwitcherProps) {
  const { user, updateProfile } = useAuth();
  const { lang, setLang } = useLanguage();

  const handleSelect = (code: AppLanguage) => {
    if (code === lang || disabled) return;
    setLang(code);
    if (user) {
      void updateProfile({ lang: code }).catch(() => undefined);
    }
  };

  return (
    <div
      className="game-lang-switcher"
      role="group"
      aria-label="Interface and clue language"
    >
      {LANG_OPTIONS.map((option, idx) => {
        const isActive = lang === option.code;
        return (
          <Fragment key={option.code}>
            {idx > 0 && (
              <span className="game-lang-sep" aria-hidden="true">
                ·
              </span>
            )}
            <button
              type="button"
              className={`game-lang-btn ${isActive ? 'active' : ''}`}
              disabled={disabled}
              aria-pressed={isActive}
              title={option.title}
              onClick={() => handleSelect(option.code)}
            >
              {option.label}
            </button>
          </Fragment>
        );
      })}
    </div>
  );
}
