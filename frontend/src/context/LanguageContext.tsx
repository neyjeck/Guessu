import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

export type AppLanguage = 'uk' | 'en' | 'ru';

export interface TranslationDictionary {
  brandTitle: string;
  navPlay: string;
  navImageMode: string;
  navProfile: string;
  navSettings: string;
  navShortText: string;
  navShortImages: string;
  navShortParty: string;
  navShortTop100: string;
  navShortFriends: string;
  switchingClueLang: string;
  imgCategoryCharacters: string;
  imgCategoryFemale: string;
  imgCategoryMale: string;
  imgStreakLabel: string;
  imgStartNextBtn: string;
  imgLoadingPrefix: string;
  imgEmptyPrompt: string;
  imgLockedLabel: string;
  imgNextBtn: string;
  imgSurrenderBtn: string;
  imgWrongGuessesTitle: string;
  imgWonPrefix: string;
  imgNextRoundBtn: string;
  imgSearchLabelPrefix: string;
  imgStepLabel: string;
  imgTierHard: string;
  imgTierMediumHard: string;
  imgTierMedium: string;
  imgTierEasy: string;
  streakLabel: string;
  bestStreakLabel: string;
  ratingLabel: string;
  loading: string;
  signIn: string;
  register: string;
  signOut: string;
  verifyBannerPrefix: string;
  verifyBannerSuffix: string;
  verifyEmailBtn: string;
  modeAiClues: string;
  modeFrameGuess: string;
  modeEndlessStreak: string;
  progressiveCluesTitle: string;
  cluePlaceholderStep1: string;
  searchLabel: string;
  searchPlaceholder: string;
  searching: string;
  noResults: string;
  selectedAnimeLabel: string;
  keyboardHint: string;
  clueStepLabel: string;
  generatingClues: string;
  startRoundBtn: string;
  guessBtn: string;
  skipBtn: string;
  giveUpBtn: string;
  wrongGuessesTitle: string;
  wonTitle: string;
  lostTitle: string;
  earnedPointsLabel: string;
  allCluesTitle: string;
  remainingCluesTitle: string;
  nextAnimeBtn: string;
  authPromptTitle: string;
  authPromptDesc: string;
  // Profile Page
  profileTitle: string;
  profileSubtitle: string;
  avatarUploadBtn: string;
  avatarUrlBtn: string;
  avatarUrlPlaceholder: string;
  avatarApplyBtn: string;
  avatarHint: string;
  nicknameLabel: string;
  nicknamePlaceholder: string;
  bioLabel: string;
  bioPlaceholder: string;
  saveChangesBtn: string;
  savingBtn: string;
  profileSavedToast: string;
  avatarSavedToast: string;
  statsSectionTitle: string;
  statRating: string;
  statMaxStreak: string;
  statCurrentStreak: string;
  statGamesPlayed: string;
  statWinRate: string;
  statWinsCount: string;
  favAnimeSectionTitle: string;
  favAnimeSectionSubtitle: string;
  addAnimeSlotBtn: string;
  favCharsSectionTitle: string;
  favCharsSectionSubtitle: string;
  addCharSlotBtn: string;
  removeSlotTitle: string;
  modalSearchAnimeTitle: string;
  modalSearchAnimePlaceholder: string;
  modalSearchCharTitle: string;
  modalSearchCharPlaceholder: string;
  modalCloseBtn: string;
  // Settings Page
  settingsTitle: string;
  settingsSubtitle: string;
  settingsLangSectionTitle: string;
  settingsLangSectionDesc: string;
  settingsThemeSectionTitle: string;
  settingsThemeSectionDesc: string;
  themeMidnightName: string;
  themeMidnightDesc: string;
  themeObsidianName: string;
  themeObsidianDesc: string;
  themeSakuraName: string;
  themeSakuraDesc: string;
  themeParchmentName: string;
  themeParchmentDesc: string;
  settingsAudioSectionTitle: string;
  settingsAudioSectionDesc: string;
  settingsAudioVolumeLabel: string;
  settingsAudioMuteBtn: string;
  settingsAudioUnmuteBtn: string;
  settingsAudioMutedTag: string;
  settingsAudioIosHint: string;
  settingsPrivacySectionTitle: string;
  settingsPrivacySectionDesc: string;
  privacyPublicProfileLabel: string;
  privacyPublicProfileDesc: string;
  privacyShowStatsLabel: string;
  privacyShowStatsDesc: string;
  privacyShowFavoritesLabel: string;
  privacyShowFavoritesDesc: string;
  settingsSavedToast: string;
  // Multiplayer & Friends Navigation
  navPlayTogether: string;
  navFriends: string;
  navLobby: string;
  // Play Together Modal
  mpModalTitle: string;
  mpTabCreate: string;
  mpTabJoin: string;
  mpModeLabel: string;
  mpModeText: string;
  mpModeTextHint: string;
  mpModeImage: string;
  mpModeImageHint: string;
  mpImageCategoryLabel: string;
  mpRoundsLabel: string;
  mpMaxPlayersLabel: string;
  mpStepTimeLabel: string;
  mpClueLangLabel: string;
  mpCreateBtn: string;
  mpCreatingBtn: string;
  mpCodeLabel: string;
  mpCodePlaceholder: string;
  mpJoinBtn: string;
  mpJoiningBtn: string;
  mpConnectingSocket: string;
  // Lobby Waiting Room
  mpLobbyRoomCode: string;
  mpCopyCode: string;
  mpCopyLink: string;
  mpCopied: string;
  mpInviteFriendsBtn: string;
  mpInviteBtn: string;
  mpInvitedBtn: string;
  mpNoFriendsToInvite: string;
  mpPlayersTitle: string;
  mpHostBadge: string;
  mpYouBadge: string;
  mpOnlineLabel: string;
  mpOfflineLabel: string;
  mpReconnectingLabel: string;
  mpKickBtn: string;
  mpRulesTitle: string;
  mpRulesHostHint: string;
  mpRulesGuestHint: string;
  mpStartGameBtn: string;
  mpWaitingForHost: string;
  mpLeaveLobbyBtn: string;
  mpSecondsShort: string;
  // Multiplayer Game & Results
  mpRoundLabel: string;
  mpStepTimerLabel: string;
  mpFinalStepTimerLabel: string;
  mpScoreboardTitle: string;
  mpWinsShort: string;
  mpPtsShort: string;
  mpNextClueVoteBtn: string;
  mpSkipRoundVoteBtn: string;
  mpVotedState: string;
  mpRaceHint: string;
  mpPreparingRound: string;
  mpRoundWinnerTitle: string;
  mpGuessedAtStepPrefix: string;
  mpNoOneGuessed: string;
  mpNextRoundCountdownPrefix: string;
  mpFinalResultsCountdownPrefix: string;
  mpHostNextRoundBtn: string;
  mpHostFinishNowBtn: string;
  mpFinalPodiumTitle: string;
  mpFinalSubtitle: string;
  mpPlayAgainBtn: string;
  mpWaitingHostRestart: string;
  mpClueHard: string;
  mpClueMedium: string;
  mpClueEasy: string;
  // Invites & Multiplayer Errors
  mpInviteReceivedTitle: string;
  mpInviteFromSuffix: string;
  mpInviteJoinBtn: string;
  mpInviteDismissBtn: string;
  mpPendingInviteLogin: string;
  mpErrInvalidCode: string;
  mpErrLobbyNotFound: string;
  mpErrLobbyFull: string;
  mpErrGameAlreadyStarted: string;
  mpErrGuessCooldown: string;
  mpErrKicked: string;
  mpErrRoundFailed: string;
  mpErrDisconnected: string;
  mpErrHostOnly: string;
  mpErrRoundNotActive: string;
  mpErrAlreadySolved: string;
  mpErrGeneric: string;
  // Friends Menu
  friendsTitle: string;
  friendsTabList: string;
  friendsTabRequests: string;
  friendsTabSearch: string;
  friendsEmptyList: string;
  friendsIncomingTitle: string;
  friendsOutgoingTitle: string;
  friendsNoIncoming: string;
  friendsNoOutgoing: string;
  friendsAcceptBtn: string;
  friendsDeclineBtn: string;
  friendsCancelBtn: string;
  friendsRemoveBtn: string;
  friendsViewProfileBtn: string;
  friendsInviteLobbyBtn: string;
  friendsAddBtn: string;
  friendsPendingBadge: string;
  friendsAlreadyBadge: string;
  friendsSearchPlaceholder: string;
  friendsSearchHint: string;
  friendsSearchEmpty: string;
  friendsAutoAcceptedToast: string;
  // User Profile Modal
  userProfileTitle: string;
  userProfileMemberSince: string;
  userProfilePrivateTitle: string;
  userProfilePrivateDesc: string;
  userProfileStatsHidden: string;
  userProfileFavoritesHidden: string;
  userProfileNoFavorites: string;
  userProfileNoBio: string;
  userProfileLoadError: string;
  // Leaderboard & Rating System
  navLeaderboard: string;
  leaderboardTitle: string;
  leaderboardSubtitle: string;
  leaderboardTabGlobal: string;
  leaderboardTabFriends: string;
  leaderboardRefreshBtn: string;
  leaderboardColRank: string;
  leaderboardColPlayer: string;
  leaderboardColRating: string;
  leaderboardColStreak: string;
  leaderboardColWinRate: string;
  leaderboardEmptyGlobal: string;
  leaderboardEmptyFriends: string;
  leaderboardFriendsAuthTitle: string;
  leaderboardFriendsAuthDesc: string;
  leaderboardLoadError: string;
  leaderboardRetryBtn: string;
  leaderboardMyRankLabel: string;
  leaderboardInTop100Badge: string;
  leaderboardPointsToTop100Prefix: string;
  leaderboardPointsShort: string;
  leaderboardWinsShort: string;
  leaderboardGlobalRankLabel: string;
  ratingTierBronze: string;
  ratingTierSilver: string;
  ratingTierGold: string;
  ratingTierPlatinum: string;
  ratingTierDiamond: string;
  ratingTierMaster: string;
  ratingDeltaLabel: string;
  ratingUnchangedSoloLobby: string;
  // Landing Page (Tokyo Editorial)
  landingKicker: string;
  landingHeadlineLead: string;
  landingHeadlineAccent: string;
  landingSubcopy: string;
  landingCtaPrimary: string;
  landingCtaSecondary: string;
  landingMetaFranchises: string;
  landingMetaClues: string;
  landingMetaFrames: string;
  landingMetaMode: string;
  landingPreviewFileTag: string;
  landingPreviewStepTag: string;
  landingPreviewClue1: string;
  landingPreviewClue2: string;
  landingPreviewMatchedLabel: string;
  landingContactHeader: string;
  landingContactStamp: string;
  landingFeature1Title: string;
  landingFeature1Desc: string;
  landingFeature2Title: string;
  landingFeature2Desc: string;
  landingFeature3Title: string;
  landingFeature3Desc: string;
  landingFeature4Title: string;
  landingFeature4Desc: string;
  landingFooterTagline: string;
  landingFooterCta: string;
  // Auth Views (Localized uk/en/ru)
  authBackToHome: string;
  authKickerLogin: string;
  authKickerRegister: string;
  authKickerVerify: string;
  authKickerReset: string;
  authTitleLogin: string;
  authTitleRegister: string;
  authTitleVerify: string;
  authTitleReset: string;
  authTabSignIn: string;
  authTabRegister: string;
  authLabelLogin: string;
  authPlaceholderLogin: string;
  authLabelPassword: string;
  authForgotPassword: string;
  authLabelUsername: string;
  authUsernameHint: string;
  authPlaceholderUsername: string;
  authLabelEmail: string;
  authPlaceholderEmail: string;
  authPlaceholderNewPassword: string;
  authPwMinLength: string;
  authPwUpper: string;
  authPwLower: string;
  authPwNumber: string;
  authVerifyDescPrefix: string;
  authVerifyDescSuffix: string;
  authLabelVerifyOtp: string;
  authForgotDesc: string;
  authResetDescPrefix: string;
  authResetDescSuffix: string;
  authLabelResetOtp: string;
  authLabelNewPassword: string;
  authSubmitting: string;
  authSubmitLogin: string;
  authSubmitRegister: string;
  authSubmitVerify: string;
  authSubmitSendReset: string;
  authSubmitReset: string;
  authSending: string;
  authResendInPrefix: string;
  authResendCode: string;
  authBackToSignIn: string;
  authOrDivider: string;
  authContinueGoogle: string;
  authErrLoginShort: string;
  authErrPasswordShort: string;
  authErrUsernameLength: string;
  authErrUsernameChars: string;
  authErrInvalidEmail: string;
  authErrWeakPassword: string;
  authErrOtpInvalid: string;
  authErrRateLimit: string;
  authErrGeneric: string;
  authInfoOtpSentPrefix: string;
  // Archivist Chat (Text Clues Redesign)
  chatArchivistName: string;
  chatArchivistTag: string;
  chatStepCounterPrefix: string;
  chatNewRoundBtn: string;
  chatClueTagPrefix: string;
  chatTypingStatus: string;
  chatWrongGuessStatus: string;
  chatWrongGuessFinalStatus: string;
  chatCorrectGuessStatus: string;
  chatSkippedNotice: string;
  chatVerdictWonStamp: string;
  chatVerdictLostStamp: string;
  chatVerdictStepsLabel: string;
  chatNextClueShortBtn: string;
  chatSendGuessAria: string;
  chatInputPlaceholder: string;
  chatYourGuessTag: string;
  chatUnrevealedCluesToggle: string;
  chatErrStart: string;
  chatErrLangSync: string;
  chatErrGuess: string;
  chatErrSkip: string;
  chatErrGiveUp: string;
  // Solo Anti-Abuse Forfeit & Optimistic Feedback
  newRoundPenaltyBadge: string;
  newRoundForfeitTooltip: string;
  newRoundForfeitConfirmPrompt: string;
  newRoundForfeitConfirmBtn: string;
  newRoundForfeitCancelBtn: string;
  newRoundForfeitedNotice: string;
  guessSendingStatus: string;
  // 35mm Contact Sheet / Character Dossier (Image Mode Redesign)
  imgFrameCounterPrefix: string;
  imgNextFrameBtn: string;
  imgContactSheetLabel: string;
  imgClickToRevealHint: string;
  imgPrevFrameAria: string;
  imgNextFrameAria: string;
  imgNewRoundBtn: string;
  imgDossierReadyTag: string;
  imgAttemptsLabel: string;
  imgErrStart: string;
  imgErrNext: string;
  imgErrGuess: string;
  imgErrSurrender: string;
  imgSearchClearAria: string;
  // Phase 3 — Multiplayer Party Feed, Lobby, Leaderboard & Player Dossier
  mpPartyAttemptMiss: string;
  mpVoteNextDividerPrefix: string;
  mpVoteSkipDividerPrefix: string;
  mpPartyActivityLabel: string;
  mpPartyNoAttempts: string;
  mpWinnerStamp: string;
  mpTimeoutStamp: string;
  mpFinalTablePlace: string;
  mpFinalTableScore: string;
  mpFinalTableWins: string;
  mpFinalTableRating: string;
  mpClueLangHint: string;
  mpLobbyTicketKicker: string;
  mpLobbyManifestoKicker: string;
  mpLobbyRosterKicker: string;
  mpLobbyAlreadyInRoom: string;
  lbKicker: string;
  lbTabGlobalShort: string;
  lbTop3Label: string;
  lbTableLabel: string;
  friendsKicker: string;
  profileDossierKicker: string;
  profileRankLabel: string;
  profileRatingShort: string;
  profileTierLabel: string;
  profileEditIdentityTitle: string;
  settingsKicker: string;
  profileErrNicknameLength: string;
  profileErrUpdate: string;
  profileErrAvatarUpload: string;
  profileErrAvatarUrl: string;
  profileErrFavUpdate: string;
  mpModalKicker: string;
  profileSearchAnimeKicker: string;
  profileSearchCharKicker: string;
  // Opening Guessing Mode
  navOpenings: string;
  navShortOpenings: string;
  opKicker: string;
  opDeckTag: string;
  opReadyTag: string;
  opEmptyPrompt: string;
  opStartBtn: string;
  opNextRoundBtn: string;
  opNewRoundBtn: string;
  opUnlockNextBtn: string;
  opSurrenderBtn: string;
  opPlayBtn: string;
  opPauseBtn: string;
  opReplayUnlockedBtn: string;
  opReplaySegmentBtn: string;
  opFullTrackUnlocked: string;
  opAutoplayBlockedCta: string;
  opBufferingLabel: string;
  opPreloadingLabel: string;
  opAudioErrorLabel: string;
  opVolumeLabel: string;
  opMuteAria: string;
  opUnmuteAria: string;
  opSegmentLocked: string;
  opSegmentActive: string;
  opSegmentUnlocked: string;
  opSongLabel: string;
  opArtistLabel: string;
  opUnknownArtist: string;
  opTierShort1: string;
  opTierShort2: string;
  opTierShort3: string;
  opTierShort4: string;
  opErrStart: string;
  opErrNext: string;
  opErrGuess: string;
  opErrSurrender: string;
  opErrAlreadyGuessed: string;
  opErrNoActiveSession: string;
  opErrRoundEnded: string;
  opErrAllSegmentsUnlocked: string;
  opErrNoOpeningsAvailable: string;
  opAudioTiersAria: string;
  opRetryAudioAria: string;
  opUnknownTitle: string;
  opAnimeFallbackPrefix: string;
  navMainAria: string;
  navMobileAria: string;
  navSoloModesLabel: string;
  navSocialRankedLabel: string;
  navModesMenuAria: string;
  navLanguageAria: string;
  navAccountMenuAria: string;
  verifyNoticeAria: string;
  pendingRequestsAria: string;
  mpModeOpening: string;
  mpModeOpeningHint: string;
  mpOpeningPreloadTitle: string;
  mpOpeningPreloadSub: string;
  mpVoteNextTierBtn: string;
  mpVoteNextTierDividerPrefix: string;
  landingFeature5Title: string;
  landingFeature5Desc: string;
  // Comment Guessing Mode
  navComments: string;
  navShortComments: string;
  cmKicker: string;
  cmModeTitle: string;
  cmReadyTag: string;
  cmEmptyPrompt: string;
  cmLangPill: string;
  cmLangTooltip: string;
  cmStartBtn: string;
  cmNextRoundBtn: string;
  cmNewRoundBtn: string;
  cmUnlockNextBtn: string;
  cmUnlockFinalBtn: string;
  cmSurrenderBtn: string;
  cmStage1: string;
  cmStage2: string;
  cmStage3: string;
  cmStage4: string;
  cmStage5: string;
  cmStageShort1: string;
  cmStageShort2: string;
  cmStageShort3: string;
  cmStageShort4: string;
  cmStageShort5: string;
  cmRedactedAria: string;
  cmUnredactedBannerTitle: string;
  cmUnredactedBannerSub: string;
  cmStagesAria: string;
  cmOriginalTitlePrefix: string;
  cmYearLabel: string;
  cmErrStart: string;
  cmErrNext: string;
  cmErrGuess: string;
  cmErrSurrender: string;
  cmErrAlreadyGuessed: string;
  cmErrNoActiveSession: string;
  cmErrRoundEnded: string;
  cmErrAllStagesUnlocked: string;
  cmErrNoCommentsAvailable: string;
  mpModeComments: string;
  mpModeCommentsHint: string;
  mpVoteNextCommentBtn: string;
  mpVoteUnredactBtn: string;
  mpVoteNextCommentDividerPrefix: string;
  landingFeature6Title: string;
  landingFeature6Desc: string;
  landingFeatureCardsTitle: string;
  landingFeatureCardsDesc: string;
  landingFeatureSocialTitle: string;
  landingFeatureSocialDesc: string;
  landingModesHeading: string;
  landingModesBadge: string;
  landingPreviewTabClues: string;
  landingPreviewTabFrames: string;
  landingPreviewTabCards: string;
  // Collectible Cards, Packs, Inventory & Profile Showcase
  navInventory: string;
  navShortInventory: string;
  packTierCommon: string;
  packTierSilver: string;
  packTierGold: string;
  packTierDiamond: string;
  packTierJade: string;
  packTypeAnime: string;
  packTypeCharacter: string;
  cardTypeAnime: string;
  cardTypeCharacter: string;
  packUnitLabel: string;
  packCardsCountLabel: string;
  packJadeGuaranteeTag: string;
  rarityLabelSSS: string;
  rarityLabelSS: string;
  rarityLabelS: string;
  rarityLabelA: string;
  rarityLabelB: string;
  rarityLabelC: string;
  rarityLabelD: string;
  rarityLabelE: string;
  invKicker: string;
  invTitle: string;
  invSubtitle: string;
  invTabPacks: string;
  invTabCards: string;
  invTotalPacksLabel: string;
  invUniqueCardsLabel: string;
  invOpenPackBtn: string;
  invOpeningPackBtn: string;
  invPacksEmptyTitle: string;
  invPacksEmptyDesc: string;
  invFilterAll: string;
  invFilterTypeLabel: string;
  invFilterRarityLabel: string;
  invSortLabel: string;
  invSortRarity: string;
  invSortCount: string;
  invSortNewest: string;
  invSearchPlaceholder: string;
  invSearchClearAria: string;
  invCardsEmptyTitle: string;
  invCardsEmptyDesc: string;
  invCardsEmptyFilteredTitle: string;
  invCardsEmptyFilteredDesc: string;
  invResetFiltersBtn: string;
  invPagePrev: string;
  invPageNext: string;
  invPaginationLabel: string;
  invErrLoadPacks: string;
  invErrLoadCards: string;
  invErrOpenPack: string;
  invRetryBtn: string;
  packModalKicker: string;
  packModalTapHint: string;
  packModalOpeningStatus: string;
  packModalCardBackAria: string;
  packModalNewBadge: string;
  packModalRevealAllBtn: string;
  packModalOpenAnotherBtn: string;
  packModalRemainingLabel: string;
  packModalAllRevealedLabel: string;
  packDropPrefix: string;
  packDropGoInventoryBtn: string;
  packDropDismissAria: string;
  showcaseSectionTitle: string;
  showcaseSectionSubtitle: string;
  showcaseEditBtn: string;
  showcaseEmptyOwn: string;
  showcaseEmptyPublic: string;
  showcaseHiddenNotice: string;
  showcaseSlotLabel: string;
  showcaseSlotEmptyLabel: string;
  showcaseEditorKicker: string;
  showcaseEditorTitle: string;
  showcaseEditorSubtitle: string;
  showcaseEditorSlotsLabel: string;
  showcaseEditorClearSlotAria: string;
  showcaseEditorClearAllBtn: string;
  showcaseEditorSaveBtn: string;
  showcaseEditorSavingBtn: string;
  showcaseEditorSavedToast: string;
  showcaseEditorErrSave: string;
  showcaseEditorPinnedTag: string;
  showcaseEditorSlotSelectedHint: string;
  showcaseEditorNoOwnedCards: string;
  showcaseGoToInventoryBtn: string;
}

const TRANSLATIONS: Record<AppLanguage, TranslationDictionary> = {
  uk: {
    brandTitle: 'Guessu',
    navPlay: 'Тексти',
    navImageMode: 'Фото-досьє',
    navProfile: 'Профіль',
    navSettings: 'Налаштування',
    navShortText: 'Текст',
    navShortImages: 'Фото',
    navShortParty: 'Паті',
    navShortTop100: 'Топ 100',
    navShortFriends: 'Друзі',
    switchingClueLang: 'Оновлення підказок українською...',
    imgCategoryCharacters: 'Персонажі',
    imgCategoryFemale: 'Жіночі',
    imgCategoryMale: 'Чоловічі',
    imgStreakLabel: 'Серія',
    imgStartNextBtn: 'Новий / Наступний раунд',
    imgLoadingPrefix: 'Завантаження 4 прогресивних зображень',
    imgEmptyPrompt:
      'Оберіть категорію вище та натисніть «Почати раунд» для гри у нескінченний режим (Важко → Легко).',
    imgLockedLabel: 'Заблоковано',
    imgNextBtn: 'Наступне фото',
    imgSurrenderBtn: 'Здатися',
    imgWrongGuessesTitle: 'Неправильні спроби:',
    imgWonPrefix: 'Правильно! Серія:',
    imgNextRoundBtn: 'Наступний раунд',
    imgSearchLabelPrefix: 'Пошук аніме',
    imgStepLabel: 'Крок',
    imgTierHard: 'ВАЖКО',
    imgTierMediumHard: 'СКЛАДНО',
    imgTierMedium: 'СЕРЕДНЬО',
    imgTierEasy: 'ЛЕГКО',
    streakLabel: 'Серія',
    bestStreakLabel: 'Рекорд',
    ratingLabel: 'Рейтинг',
    loading: 'Завантаження...',
    signIn: 'Увійти',
    register: 'Реєстрація',
    signOut: 'Вийти',
    verifyBannerPrefix: 'Ваша електронна адреса (',
    verifyBannerSuffix:
      ') ще не підтверджена. Підтвердьте пошту для захисту акаунта та відновлення пароля.',
    verifyEmailBtn: 'Підтвердити пошту',
    modeAiClues: 'ШІ Підказки',
    modeFrameGuess: 'Вгадай за кадром',
    modeEndlessStreak: 'Нескінченна серія',
    progressiveCluesTitle: 'Прогресивні підказки',
    cluePlaceholderStep1:
      'Крок 1: Живі підказки від ШІ (персонажі, лор, меми фандому) генеруються обраною мовою інтерфейсу.',
    searchLabel: 'Багатомовний пошук аніме (UA / EN / Romaji / JA / RU)',
    searchPlaceholder: 'Введіть назву аніме будь-якою мовою (мін. 2 символи)...',
    searching: 'Пошук...',
    noResults: 'Збігів не знайдено',
    selectedAnimeLabel: 'Обрано відповідь:',
    keyboardHint: '↑↓ навігація • Enter обрати • Esc закрити',
    clueStepLabel: 'Підказка',
    generatingClues: 'ШІ генерує 6 свіжих підказок для нового раунду...',
    startRoundBtn: 'Почати раунд',
    guessBtn: 'Вгадати',
    skipBtn: 'Наступна підказка (Пропустити)',
    giveUpBtn: 'Здатися',
    wrongGuessesTitle: 'Попередні спроби у цьому раунді:',
    wonTitle: 'Перемога! Ви вгадали аніме!',
    lostTitle: 'Раунд програно — серію скинуто',
    earnedPointsLabel: 'Нараховано очок',
    allCluesTitle: 'Усі 6 підказок цього раунду',
    remainingCluesTitle: 'Нерозкриті підказки',
    nextAnimeBtn: 'Наступне аніме',
    authPromptTitle: 'Увійдіть, щоб почати гру',
    authPromptDesc:
      'Соло-режим зберігає вашу поточну серію (Streak), рекорд та MMR-рейтинг у Redis і PostgreSQL.',
    profileTitle: 'Профіль гравця',
    profileSubtitle: 'Налаштуйте аватар, нікнейм, біо та вітрину колекційних карток.',
    avatarUploadBtn: 'Завантажити файл',
    avatarUrlBtn: 'URL зображення',
    avatarUrlPlaceholder: 'Вставте пряме посилання https://...',
    avatarApplyBtn: 'Застосувати',
    avatarHint: 'JPG, PNG або WEBP до 3 МБ',
    nicknameLabel: 'Нікнейм (3–24 символи)',
    nicknamePlaceholder: 'Введіть унікальний нікнейм...',
    bioLabel: 'Про себе (Біо)',
    bioPlaceholder: 'Розкажіть про свої улюблені жанри чи тайтли (до 250 символів)...',
    saveChangesBtn: 'Зберегти зміни',
    savingBtn: 'Збереження...',
    profileSavedToast: 'Профіль успішно оновлено!',
    avatarSavedToast: 'Аватар успішно оновлено!',
    statsSectionTitle: 'Ігрова статистика',
    statRating: 'Рейтинг MMR',
    statMaxStreak: 'Макс. серія',
    statCurrentStreak: 'Поточна серія',
    statGamesPlayed: 'Зіграно ігор',
    statWinRate: 'Відсоток перемог',
    statWinsCount: 'перемог',
    favAnimeSectionTitle: 'Улюблені аніме',
    favAnimeSectionSubtitle: 'До 5 тайтлів на вашій персональній вітрині',
    addAnimeSlotBtn: 'Додати аніме',
    favCharsSectionTitle: 'Улюблені персонажі',
    favCharsSectionSubtitle: 'До 5 персонажів із портретами з AniList',
    addCharSlotBtn: 'Додати персонажа',
    removeSlotTitle: 'Видалити зі слота',
    modalSearchAnimeTitle: 'Оберіть улюблене аніме',
    modalSearchAnimePlaceholder: 'Пошук аніме українською, англійською або ромаджі...',
    modalSearchCharTitle: 'Оберіть улюбленого персонажа',
    modalSearchCharPlaceholder: 'Введіть ім’я персонажа (напр. Lelouch, Killua, Frieren)...',
    modalCloseBtn: 'Закрити',
    settingsTitle: 'Налаштування',
    settingsSubtitle: 'Тема оформлення, гучність звуку для опенінгів і приватність профілю.',
    settingsLangSectionTitle: 'Мова інтерфейсу та підказок ШІ',
    settingsLangSectionDesc: 'Визначає мову меню, пошуку та генерації 6 підказок у грі.',
    settingsThemeSectionTitle: 'Тема оформлення (Комфорт для очей)',
    settingsThemeSectionDesc: 'Усі теми розроблені без сліпучо-білого фону для тривалих ігрових сесій.',
    themeMidnightName: 'Sumi Ink',
    themeMidnightDesc: 'Глибоке тепле вугільне тло (#0E0E0D) із акцентом кіноварі (за замовчуванням)',
    themeObsidianName: 'Charcoal Print',
    themeObsidianDesc: 'Трохи м’якший графітовий архівний папір (#111110)',
    themeSakuraName: 'Urushi Lacquer',
    themeSakuraDesc: 'Теплий темно-лаковий відтінок із акцентом кіноварі (#141110)',
    themeParchmentName: 'Archival Washi',
    themeParchmentDesc: 'Теплий японський папір (#ECE7DC) без відблисків із темною тушшю',
    settingsAudioSectionTitle: 'Звук',
    settingsAudioSectionDesc: 'Глобальна гучність і вимкнення звуку, синхронізовані з плеєром опенінгів у Соло та Онлайн-режимі.',
    settingsAudioVolumeLabel: 'Гучність плеєра',
    settingsAudioMuteBtn: 'Вимкнути звук',
    settingsAudioUnmuteBtn: 'Увімкнути звук',
    settingsAudioMutedTag: 'БЕЗ ЗВУКУ',
    settingsAudioIosHint: 'На iOS Safari рівень гучності регулюється апаратними кнопками пристрою; перемикач вимкнення звуку працює завжди.',
    settingsPrivacySectionTitle: 'Приватність профілю',
    settingsPrivacySectionDesc: 'Керуйте тим, яку інформацію бачать інші гравці у вашому профілі.',
    privacyPublicProfileLabel: 'Публічний профіль',
    privacyPublicProfileDesc: 'Дозволити іншим гравцям переглядати вашу сторінку профілю',
    privacyShowStatsLabel: 'Показувати ігрову статистику',
    privacyShowStatsDesc: 'Відображати ваш рейтинг, серію, кількість ігор та відсоток перемог',
    privacyShowFavoritesLabel: 'Показувати вітрину карток',
    privacyShowFavoritesDesc: 'Відображати закріплені колекційні картки у вашому публічному профілі',
    settingsSavedToast: 'Налаштування збережено!',
    navPlayTogether: 'Грати разом',
    navFriends: 'Друзі',
    navLobby: 'Лобі',
    mpModalTitle: 'Грати разом',
    mpTabCreate: 'Створити лобі',
    mpTabJoin: 'Під\'єднатися',
    mpModeLabel: 'Режим гри',
    mpModeText: 'Текстові підказки',
    mpModeTextHint: '15с / підказка',
    mpModeImage: 'Вгадування за картинками',
    mpModeImageHint: '10с / картинка',
    mpImageCategoryLabel: 'Категорія зображень',
    mpRoundsLabel: 'Кількість раундів',
    mpMaxPlayersLabel: 'Макс. гравців',
    mpStepTimeLabel: 'Таймер кроку (сек)',
    mpClueLangLabel: 'Мова підказок',
    mpCreateBtn: 'Створити лобі',
    mpCreatingBtn: 'Створення...',
    mpCodeLabel: 'Код кімнати (6 символів)',
    mpCodePlaceholder: 'Напр. K7M9PX',
    mpJoinBtn: 'Під\'єднатися',
    mpJoiningBtn: 'Підключення...',
    mpConnectingSocket: 'Підключення до сервера...',
    mpLobbyRoomCode: 'Код кімнати',
    mpCopyCode: 'Копіювати код',
    mpCopyLink: 'Копіювати посилання',
    mpCopied: 'Скопійовано!',
    mpInviteFriendsBtn: 'Запросити друзів',
    mpInviteBtn: 'Запросити',
    mpInvitedBtn: 'Запрошено!',
    mpNoFriendsToInvite: 'Поки немає друзів. Додайте їх у меню «Друзі»!',
    mpPlayersTitle: 'Гравці',
    mpHostBadge: 'Хост',
    mpYouBadge: 'Ви',
    mpOnlineLabel: 'Онлайн',
    mpOfflineLabel: 'Офлайн',
    mpReconnectingLabel: 'Перепідключення...',
    mpKickBtn: 'Вигнати',
    mpRulesTitle: 'Правила лобі',
    mpRulesHostHint: 'Ви можете змінювати правила до початку гри',
    mpRulesGuestHint: 'Лише хост може змінювати правила',
    mpStartGameBtn: 'Почати гру',
    mpWaitingForHost: 'Очікуємо, поки хост почне гру...',
    mpLeaveLobbyBtn: 'Вийти з лобі',
    mpSecondsShort: 'с',
    mpRoundLabel: 'Раунд',
    mpStepTimerLabel: 'До наступного кроку',
    mpFinalStepTimerLabel: 'Кінець раунду через',
    mpScoreboardTitle: 'Рахунок',
    mpWinsShort: 'перем.',
    mpPtsShort: 'очк.',
    mpNextClueVoteBtn: 'Наступна підказка',
    mpSkipRoundVoteBtn: 'Пропустити раунд',
    mpVotedState: 'Голос зараховано',
    mpRaceHint: 'Хто перший вгадає правильно — миттєво виграє раунд!',
    mpPreparingRound: 'Підготовка раунду',
    mpRoundWinnerTitle: 'Переможець раунду!',
    mpGuessedAtStepPrefix: 'Вгадав на кроці',
    mpNoOneGuessed: 'Ніхто не встиг вгадати!',
    mpNextRoundCountdownPrefix: 'Наступний раунд через',
    mpFinalResultsCountdownPrefix: 'Фінальні результати через',
    mpHostNextRoundBtn: 'Наступний раунд зараз',
    mpHostFinishNowBtn: 'Показати підсумки',
    mpFinalPodiumTitle: 'Фінальний п\'єдестал',
    mpFinalSubtitle: 'Матч завершено! Ось підсумки вечірки.',
    mpPlayAgainBtn: 'Зіграти ще раз',
    mpWaitingHostRestart: 'Очікуємо, поки хост перезапустить лобі...',
    mpClueHard: 'ВАЖКО',
    mpClueMedium: 'СЕРЕДНЬО',
    mpClueEasy: 'ЛЕГКО',
    mpInviteReceivedTitle: 'Запрошення в лобі!',
    mpInviteFromSuffix: 'запрошує вас у гру',
    mpInviteJoinBtn: 'Приєднатися',
    mpInviteDismissBtn: 'Відхилити',
    mpPendingInviteLogin: 'Увійдіть в акаунт, щоб автоматично приєднатися до лобі',
    mpErrInvalidCode: 'Введіть коректний 6-символьний код кімнати.',
    mpErrLobbyNotFound: 'Лобі з таким кодом не знайдено або воно вже закрите.',
    mpErrLobbyFull: 'Це лобі вже заповнене.',
    mpErrGameAlreadyStarted: 'Гра у цьому лобі вже розпочалася.',
    mpErrGuessCooldown: 'Зачекайте 1.5 секунди перед наступною спробою.',
    mpErrKicked: 'Хост вигнав вас із лобі.',
    mpErrRoundFailed: 'Не вдалося підготувати раунд. Спробуйте ще раз.',
    mpErrDisconnected: 'Немає з\'єднання із сервером. Спробуйте за мить.',
    mpErrHostOnly: 'Ця дія доступна лише хосту лобі.',
    mpErrRoundNotActive: 'Раунд зараз не активний.',
    mpErrAlreadySolved: 'Ви вже відгадали цей раунд.',
    mpErrGeneric: 'Сталася помилка. Спробуйте ще раз.',
    friendsTitle: 'Друзі',
    friendsTabList: 'Список друзів',
    friendsTabRequests: 'Запити',
    friendsTabSearch: 'Пошук гравців',
    friendsEmptyList: 'Ваш список друзів порожній. Знайдіть гравців на вкладці «Пошук»!',
    friendsIncomingTitle: 'Вхідні запити',
    friendsOutgoingTitle: 'Надіслані запити',
    friendsNoIncoming: 'Немає вхідних запитів у друзі.',
    friendsNoOutgoing: 'Немає надісланих запитів.',
    friendsAcceptBtn: 'Прийняти',
    friendsDeclineBtn: 'Відхилити',
    friendsCancelBtn: 'Скасувати',
    friendsRemoveBtn: 'Видалити',
    friendsViewProfileBtn: 'Профіль',
    friendsInviteLobbyBtn: 'У лобі',
    friendsAddBtn: 'Додати в друзі',
    friendsPendingBadge: 'Запит надіслано',
    friendsAlreadyBadge: 'У друзях',
    friendsSearchPlaceholder: 'Введіть нікнейм гравця (мін. 2 символи)...',
    friendsSearchHint: 'Введіть щонайменше 2 символи для пошуку гравців.',
    friendsSearchEmpty: 'Гравців із таким нікнеймом не знайдено.',
    friendsAutoAcceptedToast: 'Запит автоматично прийнято — ви тепер друзі!',
    userProfileTitle: 'Профіль гравця',
    userProfileMemberSince: 'У грі з',
    userProfilePrivateTitle: 'Приватний профіль',
    userProfilePrivateDesc: 'Цей гравець обмежив доступ до свого профілю. Додайте його в друзі, щоб бачити статистику та улюблені тайтли.',
    userProfileStatsHidden: 'Гравець приховав ігрову статистику.',
    userProfileFavoritesHidden: 'Гравець приховав вітрину улюблених аніме та персонажів.',
    userProfileNoFavorites: 'Поки що порожньо.',
    userProfileNoBio: 'Гравець ще не додав опис.',
    userProfileLoadError: 'Не вдалося завантажити профіль.',
    navLeaderboard: 'Рейтинг',
    leaderboardTitle: 'Топ 100 гравців',
    leaderboardSubtitle: 'Найкращі знавці аніме за живим рейтингом',
    leaderboardTabGlobal: 'Глобальний Топ 100',
    leaderboardTabFriends: 'Друзі',
    leaderboardRefreshBtn: 'Оновити',
    leaderboardColRank: 'Місце',
    leaderboardColPlayer: 'Гравець',
    leaderboardColRating: 'Рейтинг',
    leaderboardColStreak: 'Макс. серія',
    leaderboardColWinRate: 'Перемоги',
    leaderboardEmptyGlobal: 'Таблиця лідерів поки порожня. Зіграйте перший раунд!',
    leaderboardEmptyFriends: 'Додайте друзів, щоб змагатися за першість у рейтингу!',
    leaderboardFriendsAuthTitle: 'Увійдіть, щоб бачити рейтинг друзів',
    leaderboardFriendsAuthDesc: 'Порівнюйте свій рейтинг, серії та відсоток перемог із друзями.',
    leaderboardLoadError: 'Не вдалося завантажити таблицю лідерів.',
    leaderboardRetryBtn: 'Спробувати знову',
    leaderboardMyRankLabel: 'Ваше місце',
    leaderboardInTop100Badge: 'У Топ 100',
    leaderboardPointsToTop100Prefix: 'До Топ 100:',
    leaderboardPointsShort: 'очок',
    leaderboardWinsShort: 'перемог',
    leaderboardGlobalRankLabel: 'Глобальний ранг',
    ratingTierBronze: 'Бронза',
    ratingTierSilver: 'Срібло',
    ratingTierGold: 'Золото',
    ratingTierPlatinum: 'Платина',
    ratingTierDiamond: 'Діамант',
    ratingTierMaster: 'Майстер',
    ratingDeltaLabel: 'Рейтинг',
    ratingUnchangedSoloLobby: 'Соло-лобі: рейтинг не змінюється (потрібно 2+ гравці)',
    landingKicker: 'ARCHIVE // ANIME TRIVIA',
    landingHeadlineLead: 'Вгадай аніме за слідом, кадром або ',
    landingHeadlineAccent: 'одним натяком.',
    landingSubcopy:
      'Прогресивні ШІ-підказки, градовані фото-досьє персонажів, паті-лобі в реальному часі та живий рейтинг Топ-100 — українською, англійською та російською.',
    landingCtaPrimary: 'Почати гру',
    landingCtaSecondary: 'Увійти в акаунт',
    landingMetaFranchises: 'Франшиз в архіві',
    landingMetaClues: 'Підказок на раунд',
    landingMetaFrames: 'Кадрів досьє',
    landingMetaMode: 'Паті-лобі',
    landingPreviewFileTag: 'FILE // 0419 · TEXT DEDUCTION',
    landingPreviewStepTag: 'STEP 02 / 06',
    landingPreviewClue1:
      'Самопроголошений божевільний учений випадково перетворює мікрохвильовку в Акіхабарі на пристрій для надсилання повідомлень у минуле.',
    landingPreviewClue2:
      '«El Psy Kongroo» — фраза, якою головний герой завершує вигадані телефонні розмови, намагаючись врятувати друзів від часових ліній.',
    landingPreviewMatchedLabel: 'ЗБІГ ПІДТВЕРДЖЕНО',
    landingContactHeader: 'CONTACT SHEET // 04 FRAMES',
    landingContactStamp: 'ДОСЬЄ',
    landingFeature1Title: 'Чат-підказки',
    landingFeature1Desc:
      'Шість прогресивних підказок від неочевидного лору до прямих натяків у форматі живого діалогу.',
    landingFeature2Title: 'Фото-досьє',
    landingFeature2Desc:
      'Чотири градовані кадри персонажів від складних другорядних облич до культових героїв.',
    landingFeature3Title: 'Паті-лобі',
    landingFeature3Desc:
      'Кімнати реального часу з друзями: спільний таймер, перегони за першу відповідь та швидкі інвайти.',
    landingFeature4Title: 'Топ-100 рейтинг',
    landingFeature4Desc:
      'Змагальна ELO-система, рангові ліги, серії перемог і персональна вітрина улюблених тайтлів.',
    landingFooterTagline: 'Архівна дедукція для знавців аніме.',
    landingFooterCta: 'Створити акаунт',
    authBackToHome: 'На головну',
    authKickerLogin: 'AUTH // ACCESS DOSSIER',
    authKickerRegister: 'AUTH // NEW CHALLENGER',
    authKickerVerify: 'AUTH // EMAIL VERIFICATION',
    authKickerReset: 'AUTH // RECOVERY PROTOCOL',
    authTitleLogin: 'Вхід до архіву',
    authTitleRegister: 'Реєстрація гравця',
    authTitleVerify: 'Підтвердження пошти',
    authTitleReset: 'Скидання пароля',
    authTabSignIn: 'Увійти',
    authTabRegister: 'Реєстрація',
    authLabelLogin: 'Email або нікнейм',
    authPlaceholderLogin: 'username або you@example.com',
    authLabelPassword: 'Пароль',
    authForgotPassword: 'Забули пароль?',
    authLabelUsername: 'Нікнейм',
    authUsernameHint: '(3–20 символів, латиниця/цифри/_)',
    authPlaceholderUsername: 'otaku_detective',
    authLabelEmail: 'Електронна пошта',
    authPlaceholderEmail: 'challenger@example.com',
    authPlaceholderNewPassword: 'Мін. 8 символів: A-Z, a-z, 0-9',
    authPwMinLength: '8+ символів',
    authPwUpper: '1 велика літера',
    authPwLower: '1 мала літера',
    authPwNumber: '1 цифра',
    authVerifyDescPrefix: 'Введіть 6-значний код підтвердження, надісланий на ',
    authVerifyDescSuffix: '. Код дійсний протягом 10 хвилин.',
    authLabelVerifyOtp: '6-значний код підтвердження',
    authForgotDesc:
      'Введіть електронну пошту вашого акаунта — ми надішлемо 6-значний код для скидання пароля.',
    authResetDescPrefix: 'Введіть 6-значний код із листа на ',
    authResetDescSuffix: ' та задайте новий пароль.',
    authLabelResetOtp: '6-значний код скидання',
    authLabelNewPassword: 'Новий пароль',
    authSubmitting: 'Зачекайте...',
    authSubmitLogin: 'Увійти',
    authSubmitRegister: 'Створити акаунт',
    authSubmitVerify: 'Підтвердити пошту',
    authSubmitSendReset: 'Надіслати код',
    authSubmitReset: 'Зберегти пароль',
    authSending: 'Надсилання...',
    authResendInPrefix: 'Повторно через ',
    authResendCode: 'Надіслати код ще раз',
    authBackToSignIn: 'Назад до входу',
    authOrDivider: 'або',
    authContinueGoogle: 'Продовжити з Google',
    authErrLoginShort: 'Введіть коректний нікнейм або email (мін. 3 символи).',
    authErrPasswordShort: 'Пароль має містити щонайменше 8 символів.',
    authErrUsernameLength: 'Нікнейм має містити від 3 до 20 символів.',
    authErrUsernameChars:
      'Нікнейм може містити лише латинські літери, цифри та підкреслення.',
    authErrInvalidEmail: 'Введіть коректну електронну адресу.',
    authErrWeakPassword:
      'Пароль має містити щонайменше 8 символів, велику й малу літери та цифру.',
    authErrOtpInvalid: 'Введіть коректний 6-значний код.',
    authErrRateLimit: 'Забагато спроб. Зачекайте 60 секунд і спробуйте ще раз.',
    authErrGeneric: 'Сталася непередбачена помилка. Спробуйте ще раз.',
    authInfoOtpSentPrefix: '6-значний код підтвердження надіслано на ',
    chatArchivistName: 'АРХІВІСТ',
    chatArchivistTag: 'AI ПІДКАЗКИ',
    chatStepCounterPrefix: 'КРОК',
    chatNewRoundBtn: 'Новий раунд',
    chatClueTagPrefix: 'ПІДКАЗКА',
    chatTypingStatus: 'Архівіст друкує...',
    chatWrongGuessStatus: 'Не співпало — спробуй ще',
    chatWrongGuessFinalStatus: 'Не співпало — спроби вичерпано',
    chatCorrectGuessStatus: 'Точний збіг!',
    chatSkippedNotice: 'Відкрито наступну підказку',
    chatVerdictWonStamp: 'ВГАДАНО',
    chatVerdictLostStamp: 'РОЗКРИТО',
    chatVerdictStepsLabel: 'Кроків',
    chatNextClueShortBtn: 'Наступна підказка',
    chatSendGuessAria: 'Надіслати відповідь',
    chatInputPlaceholder: 'Введіть назву аніме...',
    chatYourGuessTag: 'ВАША СПРОБА',
    chatUnrevealedCluesToggle: 'Нерозкриті підказки',
    chatErrStart: 'Не вдалося почати раунд. Спробуйте ще раз.',
    chatErrLangSync: 'Не вдалося оновити підказки обраною мовою.',
    chatErrGuess: 'Не вдалося надіслати відповідь.',
    chatErrSkip: 'Не вдалося відкрити наступну підказку.',
    chatErrGiveUp: 'Не вдалося завершити раунд.',
    newRoundPenaltyBadge: '-10',
    newRoundForfeitTooltip:
      'Перезапуск активного раунду зараховується як поразка (-10 MMR та скидання серії)',
    newRoundForfeitConfirmPrompt:
      'Покинути поточний раунд? Це зарахується як здача (-10 MMR і скидання серії).',
    newRoundForfeitConfirmBtn: 'Здатися (-10)',
    newRoundForfeitCancelBtn: 'Скасувати',
    newRoundForfeitedNotice:
      'Попередній раунд завершено як поразку (-10 MMR, серію скинуто).',
    guessSendingStatus: 'Перевіряємо...',
    imgFrameCounterPrefix: 'КАДР',
    imgNextFrameBtn: 'Наступний кадр',
    imgContactSheetLabel: 'КОНТАКТНИЙ ЛИСТ // 35MM',
    imgClickToRevealHint: 'Відкрити кадр',
    imgPrevFrameAria: 'Попередній кадр',
    imgNextFrameAria: 'Наступний кадр',
    imgNewRoundBtn: 'Новий раунд',
    imgDossierReadyTag: 'ДОСЬЄ ПЕРСОНАЖІВ // 04 КАДРИ',
    imgAttemptsLabel: 'Спроби',
    imgErrStart: 'Не вдалося почати раунд. Спробуйте ще раз.',
    imgErrNext: 'Не вдалося відкрити наступний кадр.',
    imgErrGuess: 'Не вдалося надіслати відповідь.',
    imgErrSurrender: 'Не вдалося завершити раунд.',
    imgSearchClearAria: 'Очистити пошук',
    mpPartyAttemptMiss: 'мимо',
    mpVoteNextDividerPrefix: 'Голос за наступну підказку:',
    mpVoteSkipDividerPrefix: 'Голос за пропуск раунду:',
    mpPartyActivityLabel: 'АКТИВНІСТЬ КІМНАТИ',
    mpPartyNoAttempts: 'Ще немає спроб у цьому раунді',
    mpWinnerStamp: 'ПЕРШИЙ ВГАДАВ',
    mpTimeoutStamp: 'ЧАС ВИЙШОВ',
    mpFinalTablePlace: 'МІСЦЕ',
    mpFinalTableScore: 'ОЧКИ',
    mpFinalTableWins: 'РАУНДИ',
    mpFinalTableRating: 'РЕЙТИНГ',
    mpClueLangHint: 'Мова генерації підказок для цієї кімнати',
    mpLobbyTicketKicker: 'КОД КІМНАТИ',
    mpLobbyManifestoKicker: 'РЕГЛАМЕНТ МАТЧУ',
    mpLobbyRosterKicker: 'СКЛАД КІМНАТИ',
    mpLobbyAlreadyInRoom: 'У кімнаті',
    lbKicker: 'РЕЙТИНГ // ТОП-100',
    lbTabGlobalShort: 'Глобальний',
    lbTop3Label: 'ТРІЙКА ЛІДЕРІВ',
    lbTableLabel: 'ТАБЛИЦЯ // #04—#100',
    friendsKicker: 'КОНТАКТИ // СОЦІАЛЬНЕ',
    profileDossierKicker: 'ДОСЬЄ ГРАВЦЯ',
    profileRankLabel: 'РАНГ',
    profileRatingShort: 'РЕЙТИНГ',
    profileTierLabel: 'ЛІГА',
    profileEditIdentityTitle: 'ІДЕНТИЧНІСТЬ ТА БІО',
    settingsKicker: 'СИСТЕМА // КОНФІГУРАЦІЯ',
    profileErrNicknameLength: 'Нікнейм має містити від 3 до 24 символів.',
    profileErrUpdate: 'Не вдалося оновити профіль.',
    profileErrAvatarUpload: 'Не вдалося завантажити аватар.',
    profileErrAvatarUrl: 'Некоректний URL аватара.',
    profileErrFavUpdate: 'Не вдалося оновити вітрину улюбленого.',
    mpModalKicker: 'ПАТІ-ЛОБІ // ОНЛАЙН',
    profileSearchAnimeKicker: 'АРХІВ // ПОШУК АНІМЕ',
    profileSearchCharKicker: 'ANILIST // ПОШУК ПЕРСОНАЖА',
    // Opening Guessing Mode (UA)
    navOpenings: 'Опенінги',
    navShortOpenings: 'Опенінги',
    opKicker: 'АРХІВ // ОПЕНІНГИ',
    opDeckTag: 'ДЕКА // АУДІО-АРХІВ',
    opReadyTag: 'КАСЕТА // 04 СЕГМЕНТИ (0–15С)',
    opEmptyPrompt:
      'Вгадай аніме-франшизу за уривками опенінга: 0–2с, 2–5с, 5–10с та 10–15с. Чим швидше — тим вищий рейтинг.',
    opStartBtn: 'Почати раунд',
    opNextRoundBtn: 'Наступний опенінг',
    opNewRoundBtn: 'Новий раунд',
    opUnlockNextBtn: 'Відкрити наступний уривок',
    opSurrenderBtn: 'Здатися',
    opPlayBtn: 'Слухати',
    opPauseBtn: 'Пауза',
    opReplayUnlockedBtn: 'Спочатку (0–{end}с)',
    opReplaySegmentBtn: 'Уривок ({start}–{end}с)',
    opFullTrackUnlocked: 'ПОВНИЙ ТРЕК РОЗБЛОКОВАНО',
    opAutoplayBlockedCta: 'Увімкнути звук та слухати',
    opBufferingLabel: 'БУФЕРИЗАЦІЯ АУДІО...',
    opPreloadingLabel: 'ЗАВАНТАЖЕННЯ ТРЕКУ...',
    opAudioErrorLabel: 'Не вдалося завантажити аудіо. Спробуйте ще раз.',
    opVolumeLabel: 'Гучність',
    opMuteAria: 'Вимкнути звук',
    opUnmuteAria: 'Увімкнути звук',
    opSegmentLocked: 'ЗАКРИТО',
    opSegmentActive: 'АКТИВНО',
    opSegmentUnlocked: 'ВІДКРИТО',
    opSongLabel: 'Трек',
    opArtistLabel: 'Виконавець',
    opUnknownArtist: 'Невідомий виконавець',
    opTierShort1: '0–2с',
    opTierShort2: '2–5с',
    opTierShort3: '5–10с',
    opTierShort4: '10–15с',
    opErrStart: 'Не вдалося почати аудіо-раунд. Спробуйте ще раз.',
    opErrNext: 'Не вдалося відкрити наступний сегмент.',
    opErrGuess: 'Не вдалося перевірити відповідь.',
    opErrSurrender: 'Не вдалося завершити раунд.',
    opErrAlreadyGuessed: 'Ви вже називали це аніме в поточному раунді.',
    opErrNoActiveSession: 'Активний раунд не знайдено. Почніть новий раунд.',
    opErrRoundEnded: 'Цей раунд уже завершено. Почніть новий раунд.',
    opErrAllSegmentsUnlocked: 'Усі 4 уривки (0–15с) вже відкрито.',
    opErrNoOpeningsAvailable: 'Каталог опенінгів тимчасово недоступний. Спробуйте пізніше.',
    opAudioTiersAria: 'Аудіо-сегменти',
    opRetryAudioAria: 'Повторити завантаження аудіо',
    opUnknownTitle: 'Невідомо',
    opAnimeFallbackPrefix: 'Аніме',
    navMainAria: 'Головна навігація',
    navMobileAria: 'Мобільна навігація',
    navSoloModesLabel: 'Соло-режими',
    navSocialRankedLabel: 'Разом і рейтинг',
    navModesMenuAria: 'Вибір режиму гри',
    navLanguageAria: 'Мова інтерфейсу',
    navAccountMenuAria: 'Меню профілю',
    verifyNoticeAria: 'Сповіщення про підтвердження пошти',
    pendingRequestsAria: 'нових запитів',
    mpModeOpening: 'Опенінги',
    mpModeOpeningHint: '4 уривки • 0–15с',
    mpOpeningPreloadTitle: 'СИНХРОНІЗАЦІЯ АУДІО',
    mpOpeningPreloadSub: 'Буферизуємо опенінг перед стартом таймера...',
    mpVoteNextTierBtn: 'Наступний уривок',
    mpVoteNextTierDividerPrefix: 'Голос за наступний уривок:',
    landingFeature5Title: 'Опенінги (Аудіо)',
    landingFeature5Desc:
      'Впізнавай культові опенінги за 2, 5, 10 або 15 секунд у соло або синхронно з друзями.',
    // Comment Guessing Mode (UA)
    navComments: 'Коментарі',
    navShortComments: 'Коменти',
    cmKicker: 'АРХІВ // ВІДГУКИ SHIKIMORI',
    cmModeTitle: 'Вгадай по коментарях',
    cmReadyTag: 'ТРЕД // 05 ЕТАПІВ (ВІД ХЕЙТУ ДО ХВАЛИ)',
    cmEmptyPrompt:
      'Вгадай аніме за реальними відгуками глядачів: від найжорсткішого хейту (1) до захвату (4), а на 5-му етапі знімаються всі чорні цензурні плашки.',
    cmLangPill: 'RU',
    cmLangTooltip: 'Оригінальні російськомовні коментарі Shikimori без перекладу',
    cmStartBtn: 'Почати раунд',
    cmNextRoundBtn: 'Наступний тред',
    cmNewRoundBtn: 'Новий раунд',
    cmUnlockNextBtn: 'Наступний коментар',
    cmUnlockFinalBtn: 'Зняти цензуру (Етап 5)',
    cmSurrenderBtn: 'Здатися',
    cmStage1: 'Хейт',
    cmStage2: 'Скепсис',
    cmStage3: 'Позитив',
    cmStage4: 'Захват',
    cmStage5: 'Без цензури',
    cmStageShort1: '01 ХЕЙТ',
    cmStageShort2: '02 СКЕПСИС',
    cmStageShort3: '03 ДОБРЕ',
    cmStageShort4: '04 ЗАХВАТ',
    cmStageShort5: '05 ВІДКРИТО',
    cmRedactedAria: 'Приховане слово',
    cmUnredactedBannerTitle: 'ЕТАП 05 // ОСТАННІЙ ШАНС',
    cmUnredactedBannerSub: 'Усі приховані назви та імена розкрито в усіх 4 коментарях.',
    cmStagesAria: 'Етапи розкриття коментарів',
    cmOriginalTitlePrefix: 'ОРИГІНАЛ',
    cmYearLabel: 'РІК',
    cmErrStart: 'Не вдалося почати раунд. Спробуйте ще раз.',
    cmErrNext: 'Не вдалося відкрити наступний етап.',
    cmErrGuess: 'Не вдалося перевірити відповідь.',
    cmErrSurrender: 'Не вдалося завершити раунд.',
    cmErrAlreadyGuessed: 'Ви вже називали це аніме в поточному раунді.',
    cmErrNoActiveSession: 'Активний раунд не знайдено. Почніть новий раунд.',
    cmErrRoundEnded: 'Цей раунд уже завершено. Почніть новий раунд.',
    cmErrAllStagesUnlocked: 'Усі 5 етапів уже розкрито.',
    cmErrNoCommentsAvailable:
      'База коментарів тимчасово порожня. Запустіть синхронізацію коментарів.',
    mpModeComments: 'Коментарі',
    mpModeCommentsHint: '5 етапів • RU відгуки',
    mpVoteNextCommentBtn: 'Наступний коментар',
    mpVoteUnredactBtn: 'Зняти цензуру',
    mpVoteNextCommentDividerPrefix: 'Голос за наступний етап:',
    landingFeature6Title: 'Вгадай по коментарях',
    landingFeature6Desc:
      '4 реальні відгуки від люті до захвату із замальованими спойлерами та 5-й етап без цензури.',
    landingFeatureCardsTitle: 'Колекційні картки',
    landingFeatureCardsDesc:
      'Вибивай бустер-паки за перемоги, відкривай 3-карткові дропи від E до нефритових SSS і збирай вітрину.',
    landingFeatureSocialTitle: 'Друзі та вітрина',
    landingFeatureSocialDesc:
      'Додавай друзів, відправляй миттєві інвайти в лобі та закріплюй 6 найкращих карток у своєму профілі.',
    landingModesHeading: 'Режими та системи гри',
    landingModesBadge: '08 МОДУЛІВ',
    landingPreviewTabClues: 'Підказки',
    landingPreviewTabFrames: 'Кадри',
    landingPreviewTabCards: 'Картки',
    navInventory: 'Інвентар',
    navShortInventory: 'Картки',
    packTierCommon: 'Звичайний',
    packTierSilver: 'Срібний',
    packTierGold: 'Золотий',
    packTierDiamond: 'Діамантовий',
    packTierJade: 'Нефритовий',
    packTypeAnime: 'Аніме',
    packTypeCharacter: 'Персонажі',
    cardTypeAnime: 'Аніме',
    cardTypeCharacter: 'Персонаж',
    packUnitLabel: 'Пак',
    packCardsCountLabel: '3 картки',
    packJadeGuaranteeTag: 'Гарантія SSS',
    rarityLabelSSS: 'SSS • Імператорська',
    rarityLabelSS: 'SS • Платинова',
    rarityLabelS: 'S • Золота',
    rarityLabelA: 'A • Багряна',
    rarityLabelB: 'B • Кобальтова',
    rarityLabelC: 'C • Бронзова',
    rarityLabelD: 'D • Сталева',
    rarityLabelE: 'E • Графітова',
    invKicker: 'АРХІВ // СХОВИЩЕ КАРТОК',
    invTitle: 'Інвентар',
    invSubtitle: 'Відкривайте отримані бустер-паки та переглядайте свою колекцію карток.',
    invTabPacks: 'Паки',
    invTabCards: 'Картки',
    invTotalPacksLabel: 'Закритих паків',
    invUniqueCardsLabel: 'Унікальних карток',
    invOpenPackBtn: 'Відкрити пак',
    invOpeningPackBtn: 'Відкриття...',
    invPacksEmptyTitle: 'Немає закритих паків',
    invPacksEmptyDesc:
      'Вигравайте раунди в будь-якому режимі (Тексти, Фото-досьє, Опенінги, Коментарі чи Онлайн), щоб отримувати колекційні паки.',
    invFilterAll: 'Усі',
    invFilterTypeLabel: 'Тип',
    invFilterRarityLabel: 'Рідкість',
    invSortLabel: 'Сортування',
    invSortRarity: 'За рідкістю',
    invSortCount: 'За кількістю',
    invSortNewest: 'Найновіші',
    invSearchPlaceholder: 'Пошук серед ваших відкритих карток...',
    invSearchClearAria: 'Очистити пошук',
    invCardsEmptyTitle: 'Колекція поки порожня',
    invCardsEmptyDesc: 'Відкрийте свій перший пак на вкладці «Паки», щоб отримати картки.',
    invCardsEmptyFilteredTitle: 'Карток не знайдено',
    invCardsEmptyFilteredDesc: 'Спробуйте змінити фільтри або пошуковий запит.',
    invResetFiltersBtn: 'Скинути фільтри',
    invPagePrev: 'Назад',
    invPageNext: 'Далі',
    invPaginationLabel: 'Сторінка',
    invErrLoadPacks: 'Не вдалося завантажити ваші паки.',
    invErrLoadCards: 'Не вдалося завантажити колекцію карток.',
    invErrOpenPack: 'Не вдалося відкрити пак. Спробуйте ще раз.',
    invRetryBtn: 'Повторити',
    packModalKicker: 'РОЗПАКУВАННЯ // 3 КАРТКИ',
    packModalTapHint: 'Натисніть на кожну картку, щоб перевернути та відкрити її',
    packModalOpeningStatus: 'Розкриваємо печатку пака...',
    packModalCardBackAria: 'Перевернути картку',
    packModalNewBadge: 'НОВА',
    packModalRevealAllBtn: 'Відкрити всі',
    packModalOpenAnotherBtn: 'Відкрити ще один',
    packModalRemainingLabel: 'Залишилось:',
    packModalAllRevealedLabel: 'Усі 3 картки додано до вашого інвентарю',
    packDropPrefix: 'Випав:',
    packDropGoInventoryBtn: 'В інвентар',
    packDropDismissAria: 'Закрити сповіщення про дроп',
    showcaseSectionTitle: 'Вітрина карток',
    showcaseSectionSubtitle: 'До 6 відкритих карток з вашого інвентарю на публічному профілі',
    showcaseEditBtn: 'Редагувати вітрину',
    showcaseEmptyOwn: 'Вітрина порожня. Закріпіть до 6 відкритих карток із вашої колекції.',
    showcaseEmptyPublic: 'Гравець ще не закріпив картки на вітрині.',
    showcaseHiddenNotice: 'Вітрина карток прихована налаштуваннями приватності.',
    showcaseSlotLabel: 'Слот',
    showcaseSlotEmptyLabel: 'Порожній слот',
    showcaseEditorKicker: 'ПРОФІЛЬ // ВІТРИНА КАРТОК',
    showcaseEditorTitle: 'Редагувати вітрину',
    showcaseEditorSubtitle: 'Оберіть слот та призначте будь-яку відкриту картку з вашого інвентарю (до 6).',
    showcaseEditorSlotsLabel: 'Слоти вітрини (01–06)',
    showcaseEditorClearSlotAria: 'Очистити слот',
    showcaseEditorClearAllBtn: 'Очистити все',
    showcaseEditorSaveBtn: 'Зберегти вітрину',
    showcaseEditorSavingBtn: 'Збереження...',
    showcaseEditorSavedToast: 'Вітрину карток оновлено!',
    showcaseEditorErrSave: 'Не вдалося зберегти вітрину карток.',
    showcaseEditorPinnedTag: 'У слоті',
    showcaseEditorSlotSelectedHint: 'Призначення у слот',
    showcaseEditorNoOwnedCards: 'У вас ще немає відкритих карток. Відкрийте паки в Інвентарі.',
    showcaseGoToInventoryBtn: 'Перейти до інвентарю',
  },
  en: {
    brandTitle: 'Guessu',
    navPlay: 'Text Mode',
    navImageMode: 'Image Mode',
    navProfile: 'Profile',
    navSettings: 'Settings',
    navShortText: 'Text',
    navShortImages: 'Images',
    navShortParty: 'Party',
    navShortTop100: 'Top 100',
    navShortFriends: 'Friends',
    switchingClueLang: 'Refreshing clues in English...',
    imgCategoryCharacters: 'Characters',
    imgCategoryFemale: 'Female',
    imgCategoryMale: 'Male',
    imgStreakLabel: 'Image Streak',
    imgStartNextBtn: 'Start / Next Round',
    imgLoadingPrefix: 'Loading 4 progressive images',
    imgEmptyPrompt:
      'Select a category above and click Start Round to play Endless Image Guessing (Hard → Easy).',
    imgLockedLabel: 'Locked',
    imgNextBtn: 'Next Image',
    imgSurrenderBtn: 'Surrender',
    imgWrongGuessesTitle: 'Wrong guesses:',
    imgWonPrefix: 'Correct! Streak:',
    imgNextRoundBtn: 'Next Round',
    imgSearchLabelPrefix: 'Search Anime',
    imgStepLabel: 'Step',
    imgTierHard: 'HARD',
    imgTierMediumHard: 'MEDIUM HARD',
    imgTierMedium: 'MEDIUM',
    imgTierEasy: 'EASY',
    streakLabel: 'Streak',
    bestStreakLabel: 'Best Streak',
    ratingLabel: 'Rating',
    loading: 'Loading...',
    signIn: 'Sign In',
    register: 'Register',
    signOut: 'Sign Out',
    verifyBannerPrefix: 'Your email address (',
    verifyBannerSuffix:
      ') is not verified yet. Verify your email to secure your account and unlock full recovery features.',
    verifyEmailBtn: 'Verify Email',
    modeAiClues: 'AI Clues',
    modeFrameGuess: 'Frame Guess',
    modeEndlessStreak: 'Endless Streak',
    progressiveCluesTitle: 'Progressive Clues',
    cluePlaceholderStep1:
      'Step 1: On-the-fly AI clues (characters, lore, Fandom trivia & memes) appear in your selected language.',
    searchLabel: 'Multilingual Search (EN / Romaji / JA / UK / RU)',
    searchPlaceholder: 'Type anime title in any supported language (min 2 chars)...',
    searching: 'Searching...',
    noResults: 'No matching anime found',
    selectedAnimeLabel: 'Selected guess:',
    keyboardHint: '↑↓ navigate • Enter select • Esc close',
    clueStepLabel: 'Clue',
    generatingClues: 'AI is generating 6 fresh clues for this round...',
    startRoundBtn: 'Start Round',
    guessBtn: 'Guess',
    skipBtn: 'Next Clue (Skip)',
    giveUpBtn: 'Give Up',
    wrongGuessesTitle: 'Previous wrong guesses in this round:',
    wonTitle: 'Victory! You guessed the anime!',
    lostTitle: 'Round Lost — Streak Reset',
    earnedPointsLabel: 'Earned Points',
    allCluesTitle: 'All 6 Clues for this Anime',
    remainingCluesTitle: 'Remaining Unrevealed Clues',
    nextAnimeBtn: 'Next Anime',
    authPromptTitle: 'Sign in to start playing',
    authPromptDesc:
      'Solo mode tracks your active session in Redis and persists your Streak, Best Streak, and Rating in PostgreSQL.',
    profileTitle: 'Player Profile',
    profileSubtitle: 'Customize your avatar, nickname, bio, and collectible card showcase.',
    avatarUploadBtn: 'Upload Image',
    avatarUrlBtn: 'Paste Image URL',
    avatarUrlPlaceholder: 'Paste direct image link https://...',
    avatarApplyBtn: 'Apply',
    avatarHint: 'JPG, PNG, or WEBP up to 3MB',
    nicknameLabel: 'Nickname (3–24 characters)',
    nicknamePlaceholder: 'Enter your unique nickname...',
    bioLabel: 'Bio',
    bioPlaceholder: 'Share your favorite anime genres, studios, or quotes (up to 250 chars)...',
    saveChangesBtn: 'Save Changes',
    savingBtn: 'Saving...',
    profileSavedToast: 'Profile updated successfully!',
    avatarSavedToast: 'Avatar updated successfully!',
    statsSectionTitle: 'Game Statistics',
    statRating: 'MMR Rating',
    statMaxStreak: 'Max Streak',
    statCurrentStreak: 'Current Streak',
    statGamesPlayed: 'Games Played',
    statWinRate: 'Win Rate (%)',
    statWinsCount: 'wins',
    favAnimeSectionTitle: 'Favorite Anime Showcase',
    favAnimeSectionSubtitle: 'Up to 5 titles featured on your profile card',
    addAnimeSlotBtn: 'Add Anime',
    favCharsSectionTitle: 'Favorite Characters Showcase',
    favCharsSectionSubtitle: 'Up to 5 characters with portraits from AniList',
    addCharSlotBtn: 'Add Character',
    removeSlotTitle: 'Remove from showcase',
    modalSearchAnimeTitle: 'Select Favorite Anime',
    modalSearchAnimePlaceholder: 'Search anime by English, Romaji, Ukrainian, or Russian title...',
    modalSearchCharTitle: 'Select Favorite Character',
    modalSearchCharPlaceholder: 'Search character name (e.g. Lelouch, Killua, Frieren)...',
    modalCloseBtn: 'Close',
    settingsTitle: 'Settings',
    settingsSubtitle: 'Configure your low-glare theme, Opening Mode audio volume, and privacy controls.',
    settingsLangSectionTitle: 'Interface & AI Clue Language',
    settingsLangSectionDesc: 'Controls the UI language as well as the language of AI-generated clues.',
    settingsThemeSectionTitle: 'Appearance & Background Theme',
    settingsThemeSectionDesc: 'Eye-comfortable low-glare presets with zero harsh pure-white backgrounds.',
    themeMidnightName: 'Sumi Ink',
    themeMidnightDesc: 'Warm archival sumi ink (#0E0E0D) with Hanko Vermilion accent (Default)',
    themeObsidianName: 'Charcoal Print',
    themeObsidianDesc: 'Soft dark charcoal print surface (#111110)',
    themeSakuraName: 'Urushi Lacquer',
    themeSakuraDesc: 'Deep warm lacquer dark theme with vermilion ink (#141110)',
    themeParchmentName: 'Archival Washi',
    themeParchmentDesc: 'Low-glare warm Japanese paper (#ECE7DC) with sumi ink text',
    settingsAudioSectionTitle: 'Audio',
    settingsAudioSectionDesc: 'Global volume and mute state synced live with the Opening Audio Deck across Solo and Online modes.',
    settingsAudioVolumeLabel: 'Master Volume',
    settingsAudioMuteBtn: 'Mute Audio',
    settingsAudioUnmuteBtn: 'Unmute Audio',
    settingsAudioMutedTag: 'MUTED',
    settingsAudioIosHint: 'On iOS Safari, device hardware buttons control output volume; the mute toggle remains active.',
    settingsPrivacySectionTitle: 'Privacy Controls',
    settingsPrivacySectionDesc: 'Choose what other players can see when viewing your profile.',
    privacyPublicProfileLabel: 'Public Profile',
    privacyPublicProfileDesc: 'Allow other players to view your profile page',
    privacyShowStatsLabel: 'Show Game Statistics',
    privacyShowStatsDesc: 'Display your MMR rating, streaks, games played, and win rate publicly',
    privacyShowFavoritesLabel: 'Show Card Showcase',
    privacyShowFavoritesDesc: 'Display your pinned collectible cards on your public profile',
    settingsSavedToast: 'Settings saved!',
    navPlayTogether: 'Play Together',
    navFriends: 'Friends',
    navLobby: 'Lobby',
    mpModalTitle: 'Play Together',
    mpTabCreate: 'Create Lobby',
    mpTabJoin: 'Join Lobby',
    mpModeLabel: 'Game Mode',
    mpModeText: 'Text Clues',
    mpModeTextHint: '15s / clue',
    mpModeImage: 'Image Guessing',
    mpModeImageHint: '10s / image',
    mpImageCategoryLabel: 'Image Category',
    mpRoundsLabel: 'Number of Rounds',
    mpMaxPlayersLabel: 'Max Players',
    mpStepTimeLabel: 'Step Timer (sec)',
    mpClueLangLabel: 'Clue Language',
    mpCreateBtn: 'Create Lobby',
    mpCreatingBtn: 'Creating...',
    mpCodeLabel: 'Room Code (6 characters)',
    mpCodePlaceholder: 'e.g. K7M9PX',
    mpJoinBtn: 'Join Lobby',
    mpJoiningBtn: 'Joining...',
    mpConnectingSocket: 'Connecting to server...',
    mpLobbyRoomCode: 'Room Code',
    mpCopyCode: 'Copy Code',
    mpCopyLink: 'Copy Invite Link',
    mpCopied: 'Copied!',
    mpInviteFriendsBtn: 'Invite Friends',
    mpInviteBtn: 'Invite',
    mpInvitedBtn: 'Invited!',
    mpNoFriendsToInvite: 'No friends yet. Add friends from the Friends menu!',
    mpPlayersTitle: 'Players',
    mpHostBadge: 'Host',
    mpYouBadge: 'You',
    mpOnlineLabel: 'Online',
    mpOfflineLabel: 'Offline',
    mpReconnectingLabel: 'Reconnecting...',
    mpKickBtn: 'Kick',
    mpRulesTitle: 'Lobby Rules',
    mpRulesHostHint: 'You can edit rules live before starting',
    mpRulesGuestHint: 'Only the host can modify lobby rules',
    mpStartGameBtn: 'Start Game',
    mpWaitingForHost: 'Waiting for the host to start the game...',
    mpLeaveLobbyBtn: 'Leave Lobby',
    mpSecondsShort: 's',
    mpRoundLabel: 'Round',
    mpStepTimerLabel: 'Next step in',
    mpFinalStepTimerLabel: 'Round ends in',
    mpScoreboardTitle: 'Scoreboard',
    mpWinsShort: 'wins',
    mpPtsShort: 'pts',
    mpNextClueVoteBtn: 'Next Clue',
    mpSkipRoundVoteBtn: 'Skip Round',
    mpVotedState: 'Voted',
    mpRaceHint: 'First player to guess correctly wins the round immediately!',
    mpPreparingRound: 'Preparing round',
    mpRoundWinnerTitle: 'Round Winner!',
    mpGuessedAtStepPrefix: 'Guessed at step',
    mpNoOneGuessed: 'No one guessed in time!',
    mpNextRoundCountdownPrefix: 'Next round in',
    mpFinalResultsCountdownPrefix: 'Final results in',
    mpHostNextRoundBtn: 'Next Round Now',
    mpHostFinishNowBtn: 'Show Final Results',
    mpFinalPodiumTitle: 'Final Standings',
    mpFinalSubtitle: 'Match finished! Here are the party standings.',
    mpPlayAgainBtn: 'Play Again',
    mpWaitingHostRestart: 'Waiting for the host to restart the lobby...',
    mpClueHard: 'HARD',
    mpClueMedium: 'MEDIUM',
    mpClueEasy: 'EASY',
    mpInviteReceivedTitle: 'Lobby Invite!',
    mpInviteFromSuffix: 'invited you to play',
    mpInviteJoinBtn: 'Join',
    mpInviteDismissBtn: 'Dismiss',
    mpPendingInviteLogin: 'Sign in to automatically join lobby',
    mpErrInvalidCode: 'Please enter a valid 6-character room code.',
    mpErrLobbyNotFound: 'Lobby not found or already closed.',
    mpErrLobbyFull: 'This lobby is already full.',
    mpErrGameAlreadyStarted: 'The game in this lobby has already started.',
    mpErrGuessCooldown: 'Please wait 1.5 seconds before guessing again.',
    mpErrKicked: 'You were removed from the lobby by the host.',
    mpErrRoundFailed: 'Failed to prepare the round. Please try again.',
    mpErrDisconnected: 'Not connected to the server. Please try again shortly.',
    mpErrHostOnly: 'Only the lobby host can perform this action.',
    mpErrRoundNotActive: 'No round is currently active.',
    mpErrAlreadySolved: 'You have already solved this round.',
    mpErrGeneric: 'Something went wrong. Please try again.',
    friendsTitle: 'Friends',
    friendsTabList: 'Friends',
    friendsTabRequests: 'Requests',
    friendsTabSearch: 'Search Users',
    friendsEmptyList: 'Your friends list is empty. Find players in the Search tab!',
    friendsIncomingTitle: 'Incoming Requests',
    friendsOutgoingTitle: 'Outgoing Requests',
    friendsNoIncoming: 'No incoming friend requests.',
    friendsNoOutgoing: 'No outgoing friend requests.',
    friendsAcceptBtn: 'Accept',
    friendsDeclineBtn: 'Decline',
    friendsCancelBtn: 'Cancel',
    friendsRemoveBtn: 'Remove',
    friendsViewProfileBtn: 'View Profile',
    friendsInviteLobbyBtn: 'Invite',
    friendsAddBtn: 'Add Friend',
    friendsPendingBadge: 'Request Sent',
    friendsAlreadyBadge: 'Friends',
    friendsSearchPlaceholder: 'Search players by nickname (min 2 chars)...',
    friendsSearchHint: 'Type at least 2 characters to search for players.',
    friendsSearchEmpty: 'No players found matching that nickname.',
    friendsAutoAcceptedToast: 'Request automatically accepted — you are now friends!',
    userProfileTitle: 'Player Profile',
    userProfileMemberSince: 'Member since',
    userProfilePrivateTitle: 'Private Profile',
    userProfilePrivateDesc: 'This player restricted profile visibility. Add them as a friend to see their stats and showcases.',
    userProfileStatsHidden: 'This player has hidden their game stats.',
    userProfileFavoritesHidden: 'This player has hidden their favorite anime & characters.',
    userProfileNoFavorites: 'Nothing added yet.',
    userProfileNoBio: 'No bio added yet.',
    userProfileLoadError: 'Failed to load player profile.',
    navLeaderboard: 'Leaderboard',
    leaderboardTitle: 'Top 100 Leaderboard',
    leaderboardSubtitle: 'Top anime guessers ranked by live rating',
    leaderboardTabGlobal: 'Global Top 100',
    leaderboardTabFriends: 'Friends',
    leaderboardRefreshBtn: 'Refresh',
    leaderboardColRank: 'Rank',
    leaderboardColPlayer: 'Player',
    leaderboardColRating: 'Rating',
    leaderboardColStreak: 'Best Streak',
    leaderboardColWinRate: 'Win Rate',
    leaderboardEmptyGlobal: 'The leaderboard is empty so far. Play the first round!',
    leaderboardEmptyFriends: 'Add friends to compete together on the friends leaderboard!',
    leaderboardFriendsAuthTitle: 'Sign in to view your Friends Leaderboard',
    leaderboardFriendsAuthDesc: 'Compare your rating, streaks, and win rate with your friends.',
    leaderboardLoadError: 'Failed to load the leaderboard.',
    leaderboardRetryBtn: 'Try Again',
    leaderboardMyRankLabel: 'Your Rank',
    leaderboardInTop100Badge: 'In Top 100',
    leaderboardPointsToTop100Prefix: 'To Top 100:',
    leaderboardPointsShort: 'pts',
    leaderboardWinsShort: 'wins',
    leaderboardGlobalRankLabel: 'Global Rank',
    ratingTierBronze: 'Bronze',
    ratingTierSilver: 'Silver',
    ratingTierGold: 'Gold',
    ratingTierPlatinum: 'Platinum',
    ratingTierDiamond: 'Diamond',
    ratingTierMaster: 'Master',
    ratingDeltaLabel: 'Rating',
    ratingUnchangedSoloLobby: 'Solo lobby: rating unchanged (2+ players required)',
    landingKicker: 'ARCHIVE // ANIME TRIVIA',
    landingHeadlineLead: 'Deduce the anime from a frame, a trace, or ',
    landingHeadlineAccent: 'a single clue.',
    landingSubcopy:
      'Progressive AI clues, tiered character contact sheets, real-time party lobbies, and a competitive Top-100 ladder — in Ukrainian, English, and Russian.',
    landingCtaPrimary: 'Start Playing',
    landingCtaSecondary: 'Sign In',
    landingMetaFranchises: 'Cataloged Franchises',
    landingMetaClues: 'Progressive Clues',
    landingMetaFrames: 'Contact Sheet Frames',
    landingMetaMode: 'Live Party Lobbies',
    landingPreviewFileTag: 'FILE // 0419 · TEXT DEDUCTION',
    landingPreviewStepTag: 'STEP 02 / 06',
    landingPreviewClue1:
      'A self-proclaimed mad scientist accidentally turns an Akihabara microwave into a device that sends text messages into the past.',
    landingPreviewClue2:
      '"El Psy Kongroo" — the sign-off he uses on fake phone calls while racing across worldlines to save his lab members.',
    landingPreviewMatchedLabel: 'MATCH CONFIRMED',
    landingContactHeader: 'CONTACT SHEET // 04 FRAMES',
    landingContactStamp: 'DOSSIER',
    landingFeature1Title: 'Clue Dossier',
    landingFeature1Desc:
      'Six progressive AI clues moving from obscure lore to sharp tells in a clean dialogue log.',
    landingFeature2Title: 'Photo Contact Sheet',
    landingFeature2Desc:
      'Four tiered character frames stepping from obscure side faces to iconic protagonists.',
    landingFeature3Title: 'Party Lobbies',
    landingFeature3Desc:
      'Real-time multiplayer rooms with synced timers, first-to-guess races, and direct friend invites.',
    landingFeature4Title: 'Top-100 Rating',
    landingFeature4Desc:
      'Competitive ELO-style ladder, rank tiers, win streaks, and customizable player dossiers.',
    landingFooterTagline: 'Archival anime deduction for sharp fans.',
    landingFooterCta: 'Create Account',
    authBackToHome: 'Back to Home',
    authKickerLogin: 'AUTH // ACCESS DOSSIER',
    authKickerRegister: 'AUTH // NEW CHALLENGER',
    authKickerVerify: 'AUTH // EMAIL VERIFICATION',
    authKickerReset: 'AUTH // RECOVERY PROTOCOL',
    authTitleLogin: 'Welcome Back',
    authTitleRegister: 'Create Challenger Account',
    authTitleVerify: 'Verify Your Email',
    authTitleReset: 'Reset Your Password',
    authTabSignIn: 'Sign In',
    authTabRegister: 'Register',
    authLabelLogin: 'Email or Username',
    authPlaceholderLogin: 'your_username or you@example.com',
    authLabelPassword: 'Password',
    authForgotPassword: 'Forgot password?',
    authLabelUsername: 'Username',
    authUsernameHint: '(3–20 chars, letters/numbers/_)',
    authPlaceholderUsername: 'otaku_detective',
    authLabelEmail: 'Email Address',
    authPlaceholderEmail: 'challenger@example.com',
    authPlaceholderNewPassword: 'Min. 8 chars with A-Z, a-z, 0-9',
    authPwMinLength: '8+ characters',
    authPwUpper: '1 uppercase letter',
    authPwLower: '1 lowercase letter',
    authPwNumber: '1 number',
    authVerifyDescPrefix: 'Enter the 6-digit verification code sent to ',
    authVerifyDescSuffix: '. The code expires in 10 minutes.',
    authLabelVerifyOtp: '6-Digit Verification Code',
    authForgotDesc:
      'Enter the email address associated with your account and we will send you a 6-digit reset code.',
    authResetDescPrefix: 'Enter the 6-digit code sent to ',
    authResetDescSuffix: ' and choose a new password.',
    authLabelResetOtp: '6-Digit Reset Code',
    authLabelNewPassword: 'New Password',
    authSubmitting: 'Please wait...',
    authSubmitLogin: 'Sign In',
    authSubmitRegister: 'Create Account',
    authSubmitVerify: 'Verify Email',
    authSubmitSendReset: 'Send Reset Code',
    authSubmitReset: 'Reset Password',
    authSending: 'Sending...',
    authResendInPrefix: 'Resend code in ',
    authResendCode: 'Resend Code',
    authBackToSignIn: 'Back to Sign In',
    authOrDivider: 'or',
    authContinueGoogle: 'Continue with Google',
    authErrLoginShort:
      'Please enter a valid username or email (at least 3 characters).',
    authErrPasswordShort: 'Password must be at least 8 characters long.',
    authErrUsernameLength: 'Username must be between 3 and 20 characters.',
    authErrUsernameChars:
      'Username may only contain letters, numbers, and underscores.',
    authErrInvalidEmail: 'Please enter a valid email address.',
    authErrWeakPassword:
      'Password must be at least 8 characters and include uppercase, lowercase, and a number.',
    authErrOtpInvalid: 'Please enter the 6-digit verification code.',
    authErrRateLimit:
      'Too many attempts. Please wait 60 seconds before trying again.',
    authErrGeneric: 'An unexpected error occurred. Please try again.',
    authInfoOtpSentPrefix: 'A 6-digit verification code has been sent to ',
    chatArchivistName: 'ARCHIVIST',
    chatArchivistTag: 'AI CLUES',
    chatStepCounterPrefix: 'STEP',
    chatNewRoundBtn: 'New Round',
    chatClueTagPrefix: 'CLUE',
    chatTypingStatus: 'Archivist is typing...',
    chatWrongGuessStatus: 'No match — try again',
    chatWrongGuessFinalStatus: 'No match — out of attempts',
    chatCorrectGuessStatus: 'Exact match!',
    chatSkippedNotice: 'Requested next clue',
    chatVerdictWonStamp: 'SOLVED',
    chatVerdictLostStamp: 'REVEALED',
    chatVerdictStepsLabel: 'Steps',
    chatNextClueShortBtn: 'Next Clue',
    chatSendGuessAria: 'Submit guess',
    chatInputPlaceholder: 'Type an anime title...',
    chatYourGuessTag: 'YOUR GUESS',
    chatUnrevealedCluesToggle: 'Unrevealed clues',
    chatErrStart: 'Failed to start round. Please try again.',
    chatErrLangSync: 'Failed to refresh clues in selected language.',
    chatErrGuess: 'Failed to submit guess.',
    chatErrSkip: 'Failed to unlock next clue.',
    chatErrGiveUp: 'Failed to end round.',
    newRoundPenaltyBadge: '-10',
    newRoundForfeitTooltip:
      'Starting a new round while unsolved counts as a forfeit (-10 MMR & resets streak)',
    newRoundForfeitConfirmPrompt:
      'Abandon this round? Counts as a forfeit (-10 MMR & resets your streak).',
    newRoundForfeitConfirmBtn: 'Forfeit (-10)',
    newRoundForfeitCancelBtn: 'Cancel',
    newRoundForfeitedNotice:
      'Previous round forfeited (-10 MMR, streak reset).',
    guessSendingStatus: 'Checking...',
    imgFrameCounterPrefix: 'FRAME',
    imgNextFrameBtn: 'Next Frame',
    imgContactSheetLabel: 'CONTACT SHEET // 35MM',
    imgClickToRevealHint: 'Reveal frame',
    imgPrevFrameAria: 'Previous frame',
    imgNextFrameAria: 'Next frame',
    imgNewRoundBtn: 'New Round',
    imgDossierReadyTag: 'CHARACTER DOSSIER // 04 FRAMES',
    imgAttemptsLabel: 'Attempts',
    imgErrStart: 'Failed to start image round. Please try again.',
    imgErrNext: 'Failed to reveal next frame.',
    imgErrGuess: 'Failed to submit guess.',
    imgErrSurrender: 'Failed to surrender round.',
    imgSearchClearAria: 'Clear search query',
    mpPartyAttemptMiss: 'miss',
    mpVoteNextDividerPrefix: 'Vote for next clue:',
    mpVoteSkipDividerPrefix: 'Vote to skip round:',
    mpPartyActivityLabel: 'PARTY ACTIVITY',
    mpPartyNoAttempts: 'No guesses yet this round',
    mpWinnerStamp: 'FIRST SOLVED',
    mpTimeoutStamp: 'TIME UP',
    mpFinalTablePlace: 'PLACE',
    mpFinalTableScore: 'SCORE',
    mpFinalTableWins: 'WINS',
    mpFinalTableRating: 'RATING',
    mpClueLangHint: 'Clue generation language for this lobby',
    mpLobbyTicketKicker: 'ROOM CODE',
    mpLobbyManifestoKicker: 'RULES MANIFESTO',
    mpLobbyRosterKicker: 'LIVE ROSTER',
    mpLobbyAlreadyInRoom: 'In room',
    lbKicker: 'LADDER // TOP 100',
    lbTabGlobalShort: 'Global',
    lbTop3Label: 'TOP 03 SHOWCASE',
    lbTableLabel: 'STANDINGS // #04—#100',
    friendsKicker: 'SOCIAL // CONTACTS',
    profileDossierKicker: 'PLAYER DOSSIER',
    profileRankLabel: 'RANK',
    profileRatingShort: 'RATING',
    profileTierLabel: 'TIER',
    profileEditIdentityTitle: 'IDENTITY & BIO',
    settingsKicker: 'SYSTEM // PREFERENCES',
    profileErrNicknameLength: 'Nickname must be between 3 and 24 characters.',
    profileErrUpdate: 'Failed to update profile.',
    profileErrAvatarUpload: 'Failed to upload avatar.',
    profileErrAvatarUrl: 'Invalid avatar URL.',
    profileErrFavUpdate: 'Failed to update favorites showcase.',
    mpModalKicker: 'PARTY LOBBY // LIVE',
    profileSearchAnimeKicker: 'ARCHIVE // ANIME SEARCH',
    profileSearchCharKicker: 'ANILIST // CHARACTER SEARCH',
    // Opening Guessing Mode (EN)
    navOpenings: 'Openings',
    navShortOpenings: 'Openings',
    opKicker: 'ARCHIVE // OPENINGS',
    opDeckTag: 'TAPE DECK // AUDIO ARCHIVE',
    opReadyTag: 'REEL // 04 TIERS (0–15S)',
    opEmptyPrompt:
      'Identify the anime franchise from progressive opening clips: 0–2s, 2–5s, 5–10s, and 10–15s. Earlier solves earn higher MMR.',
    opStartBtn: 'Start Round',
    opNextRoundBtn: 'Next Opening',
    opNewRoundBtn: 'New Round',
    opUnlockNextBtn: 'Unlock Next Segment',
    opSurrenderBtn: 'Give Up',
    opPlayBtn: 'Play',
    opPauseBtn: 'Pause',
    opReplayUnlockedBtn: 'From Start (0–{end}s)',
    opReplaySegmentBtn: 'Segment ({start}–{end}s)',
    opFullTrackUnlocked: 'FULL PREVIEW UNLOCKED',
    opAutoplayBlockedCta: 'Enable Sound & Play',
    opBufferingLabel: 'BUFFERING AUDIO...',
    opPreloadingLabel: 'PRELOADING TRACK...',
    opAudioErrorLabel: 'Unable to load opening audio. Please retry.',
    opVolumeLabel: 'Volume',
    opMuteAria: 'Mute audio',
    opUnmuteAria: 'Unmute audio',
    opSegmentLocked: 'LOCKED',
    opSegmentActive: 'ACTIVE',
    opSegmentUnlocked: 'OPEN',
    opSongLabel: 'Track',
    opArtistLabel: 'Artist',
    opUnknownArtist: 'Unknown Artist',
    opTierShort1: '0–2s',
    opTierShort2: '2–5s',
    opTierShort3: '5–10s',
    opTierShort4: '10–15s',
    opErrStart: 'Failed to start opening round. Please try again.',
    opErrNext: 'Failed to unlock the next audio segment.',
    opErrGuess: 'Failed to submit guess.',
    opErrSurrender: 'Failed to surrender round.',
    opErrAlreadyGuessed: 'You have already guessed this anime in the current round.',
    opErrNoActiveSession: 'No active opening round found. Start a new round first.',
    opErrRoundEnded: 'This round has already ended. Start a new round to continue.',
    opErrAllSegmentsUnlocked: 'All 4 audio segments (0–15s) are already unlocked.',
    opErrNoOpeningsAvailable: 'No active anime openings are available right now. Please try again later.',
    opAudioTiersAria: 'Audio tiers',
    opRetryAudioAria: 'Retry audio playback',
    opUnknownTitle: 'Unknown',
    opAnimeFallbackPrefix: 'Anime',
    navMainAria: 'Main navigation',
    navMobileAria: 'Mobile primary navigation',
    navSoloModesLabel: 'Solo Modes',
    navSocialRankedLabel: 'Multiplayer & Ranked',
    navModesMenuAria: 'Select game mode',
    navLanguageAria: 'Interface language',
    navAccountMenuAria: 'Account menu',
    verifyNoticeAria: 'Email verification notice',
    pendingRequestsAria: 'pending requests',
    mpModeOpening: 'Openings',
    mpModeOpeningHint: '4 tiers • 0–15s',
    mpOpeningPreloadTitle: 'SYNCING AUDIO',
    mpOpeningPreloadSub: 'Preloading opening track before timer starts...',
    mpVoteNextTierBtn: 'Next Audio Tier',
    mpVoteNextTierDividerPrefix: 'Vote for next audio tier:',
    landingFeature5Title: 'Openings (Audio)',
    landingFeature5Desc:
      'Guess iconic anime openings in 2, 5, 10, or 15 seconds solo or synced live with friends.',
    // Comment Guessing Mode (EN)
    navComments: 'Comments',
    navShortComments: 'Comments',
    cmKicker: 'ARCHIVE // SHIKIMORI THREAD',
    cmModeTitle: 'Guess by Comments',
    cmReadyTag: 'THREAD // 05 STAGES (HATE TO PRAISE)',
    cmEmptyPrompt:
      'Identify the anime from real Russian viewer reviews: starting with harsh hate (1) up to glowing praise (4). Stage 5 lifts every redaction bar.',
    cmLangPill: 'RU',
    cmLangTooltip: 'Original Russian Shikimori user comments (untranslated)',
    cmStartBtn: 'Start Round',
    cmNextRoundBtn: 'Next Thread',
    cmNewRoundBtn: 'New Round',
    cmUnlockNextBtn: 'Next Comment',
    cmUnlockFinalBtn: 'Lift Redactions (Stage 5)',
    cmSurrenderBtn: 'Surrender',
    cmStage1: 'Toxic Hate',
    cmStage2: 'Skeptical',
    cmStage3: 'Positive',
    cmStage4: 'High Praise',
    cmStage5: 'Unredacted',
    cmStageShort1: '01 HATE',
    cmStageShort2: '02 MIXED',
    cmStageShort3: '03 GOOD',
    cmStageShort4: '04 PRAISE',
    cmStageShort5: '05 UNMASKED',
    cmRedactedAria: 'Redacted word',
    cmUnredactedBannerTitle: 'STAGE 05 // FINAL CHANCE',
    cmUnredactedBannerSub: 'All redaction bars have been lifted across all 4 comments.',
    cmStagesAria: 'Comment reveal stages',
    cmOriginalTitlePrefix: 'ORIGINAL',
    cmYearLabel: 'YEAR',
    cmErrStart: 'Failed to start comment round. Please try again.',
    cmErrNext: 'Failed to unlock the next stage.',
    cmErrGuess: 'Failed to submit your guess.',
    cmErrSurrender: 'Failed to end the round.',
    cmErrAlreadyGuessed: 'You have already guessed this anime in this round.',
    cmErrNoActiveSession: 'No active round found. Start a new round.',
    cmErrRoundEnded: 'This round has already ended. Start a new round.',
    cmErrAllStagesUnlocked: 'All 5 stages are already unlocked.',
    cmErrNoCommentsAvailable:
      'No comment packs are synced yet. Run the comment sync script first.',
    mpModeComments: 'Comments',
    mpModeCommentsHint: '5 stages • RU reviews',
    mpVoteNextCommentBtn: 'Next Comment',
    mpVoteUnredactBtn: 'Lift Redactions',
    mpVoteNextCommentDividerPrefix: 'Vote for next stage:',
    landingFeature6Title: 'Guess by Comments',
    landingFeature6Desc:
      '4 real viewer comments from pure hate to high praise with blackout redactions — unmasked on Stage 5.',
    landingFeatureCardsTitle: 'Collectible Cards',
    landingFeatureCardsDesc:
      'Earn booster packs from victories, flip 3-card pulls from E to Imperial Jade SSS, and build your vault.',
    landingFeatureSocialTitle: 'Friends & Showcase',
    landingFeatureSocialDesc:
      'Add friends, fire live lobby invites, and pin your 6 rarest owned cards to your public profile.',
    landingModesHeading: 'Game Modes & Systems',
    landingModesBadge: '08 MODULES',
    landingPreviewTabClues: 'Clues',
    landingPreviewTabFrames: 'Frames',
    landingPreviewTabCards: 'Cards',
    navInventory: 'Inventory',
    navShortInventory: 'Vault',
    packTierCommon: 'Common',
    packTierSilver: 'Silver',
    packTierGold: 'Gold',
    packTierDiamond: 'Diamond',
    packTierJade: 'Jade',
    packTypeAnime: 'Anime',
    packTypeCharacter: 'Characters',
    cardTypeAnime: 'Anime',
    cardTypeCharacter: 'Character',
    packUnitLabel: 'Pack',
    packCardsCountLabel: '3 cards',
    packJadeGuaranteeTag: 'Guaranteed SSS',
    rarityLabelSSS: 'SSS • Imperial',
    rarityLabelSS: 'SS • Platinum',
    rarityLabelS: 'S • Gold',
    rarityLabelA: 'A • Crimson',
    rarityLabelB: 'B • Cobalt',
    rarityLabelC: 'C • Bronze',
    rarityLabelD: 'D • Steel',
    rarityLabelE: 'E • Graphite',
    invKicker: 'ARCHIVE // CARD VAULT',
    invTitle: 'Inventory',
    invSubtitle: 'Open earned booster packs and inspect your collectible anime and character cards.',
    invTabPacks: 'Packs',
    invTabCards: 'Cards',
    invTotalPacksLabel: 'Unopened Packs',
    invUniqueCardsLabel: 'Unique Cards',
    invOpenPackBtn: 'Open Pack',
    invOpeningPackBtn: 'Opening...',
    invPacksEmptyTitle: 'No Unopened Packs',
    invPacksEmptyDesc:
      'Win rounds across any mode (Text, Images, Openings, Comments, or Online) to earn booster pack drops.',
    invFilterAll: 'All',
    invFilterTypeLabel: 'Type',
    invFilterRarityLabel: 'Rarity',
    invSortLabel: 'Sort',
    invSortRarity: 'Rarity',
    invSortCount: 'Quantity',
    invSortNewest: 'Newest',
    invSearchPlaceholder: 'Search within your opened cards...',
    invSearchClearAria: 'Clear search',
    invCardsEmptyTitle: 'No Cards Collected Yet',
    invCardsEmptyDesc: 'Open your first pack in the Packs tab to start building your archive.',
    invCardsEmptyFilteredTitle: 'No Matching Cards',
    invCardsEmptyFilteredDesc: 'Try adjusting your type, rarity, or search query.',
    invResetFiltersBtn: 'Reset Filters',
    invPagePrev: 'Prev',
    invPageNext: 'Next',
    invPaginationLabel: 'Page',
    invErrLoadPacks: 'Failed to load your owned packs.',
    invErrLoadCards: 'Failed to load your card collection.',
    invErrOpenPack: 'Failed to open pack. Please try again.',
    invRetryBtn: 'Retry',
    packModalKicker: 'UNSEALING // 3 CARDS',
    packModalTapHint: 'Click each face-down plate to flip and reveal your cards',
    packModalOpeningStatus: 'Breaking archival seal...',
    packModalCardBackAria: 'Flip card',
    packModalNewBadge: 'NEW',
    packModalRevealAllBtn: 'Reveal All',
    packModalOpenAnotherBtn: 'Open Another',
    packModalRemainingLabel: 'Remaining:',
    packModalAllRevealedLabel: 'All 3 cards have been stored in your inventory',
    packDropPrefix: 'Dropped:',
    packDropGoInventoryBtn: 'Inventory',
    packDropDismissAria: 'Dismiss pack drop notice',
    showcaseSectionTitle: 'Card Showcase',
    showcaseSectionSubtitle: 'Pin up to 6 opened cards from your inventory to your public profile',
    showcaseEditBtn: 'Edit Showcase',
    showcaseEmptyOwn: 'Your showcase is empty. Pin up to 6 opened cards from your collection.',
    showcaseEmptyPublic: 'This player has not pinned any cards yet.',
    showcaseHiddenNotice: 'Card showcase is hidden by privacy settings.',
    showcaseSlotLabel: 'Slot',
    showcaseSlotEmptyLabel: 'Empty Slot',
    showcaseEditorKicker: 'PROFILE // CARD SHOWCASE',
    showcaseEditorTitle: 'Edit Card Showcase',
    showcaseEditorSubtitle: 'Select a slot and assign any opened card from your inventory (up to 6).',
    showcaseEditorSlotsLabel: 'Showcase Slots (01–06)',
    showcaseEditorClearSlotAria: 'Clear slot',
    showcaseEditorClearAllBtn: 'Clear All',
    showcaseEditorSaveBtn: 'Save Showcase',
    showcaseEditorSavingBtn: 'Saving...',
    showcaseEditorSavedToast: 'Card showcase updated!',
    showcaseEditorErrSave: 'Failed to update card showcase.',
    showcaseEditorPinnedTag: 'Slot',
    showcaseEditorSlotSelectedHint: 'Assigning to slot',
    showcaseEditorNoOwnedCards: 'You have no opened cards yet. Open packs in your Inventory first.',
    showcaseGoToInventoryBtn: 'Go to Inventory',
  },
  ru: {
    brandTitle: 'Guessu',
    navPlay: 'Тексты',
    navImageMode: 'Фото-досье',
    navProfile: 'Профиль',
    navSettings: 'Настройки',
    navShortText: 'Текст',
    navShortImages: 'Фото',
    navShortParty: 'Пати',
    navShortTop100: 'Топ 100',
    navShortFriends: 'Друзья',
    switchingClueLang: 'Обновляем подсказки на русском...',
    imgCategoryCharacters: 'Персонажи',
    imgCategoryFemale: 'Женские',
    imgCategoryMale: 'Мужские',
    imgStreakLabel: 'Серия',
    imgStartNextBtn: 'Новый / Следующий раунд',
    imgLoadingPrefix: 'Загрузка 4 прогрессивных изображений',
    imgEmptyPrompt:
      'Выберите категорию выше и нажмите «Начать раунд» для бесконечного режима по картинкам (Сложно → Легко).',
    imgLockedLabel: 'Заблокировано',
    imgNextBtn: 'Следующее фото',
    imgSurrenderBtn: 'Сдаться',
    imgWrongGuessesTitle: 'Неверные попытки:',
    imgWonPrefix: 'Верно! Серия:',
    imgNextRoundBtn: 'Следующий раунд',
    imgSearchLabelPrefix: 'Поиск аниме',
    imgStepLabel: 'Шаг',
    imgTierHard: 'СЛОЖНО',
    imgTierMediumHard: 'ВЫШЕ СРЕДНЕГО',
    imgTierMedium: 'СРЕДНЕ',
    imgTierEasy: 'ЛЕГКО',
    streakLabel: 'Серия',
    bestStreakLabel: 'Рекорд',
    ratingLabel: 'Рейтинг',
    loading: 'Загрузка...',
    signIn: 'Войти',
    register: 'Регистрация',
    signOut: 'Выйти',
    verifyBannerPrefix: 'Ваш email (',
    verifyBannerSuffix:
      ') ещё не подтверждён. Подтвердите почту для защиты аккаунта и восстановления доступа.',
    verifyEmailBtn: 'Подтвердить почту',
    modeAiClues: 'ИИ Подсказки',
    modeFrameGuess: 'Угадай по кадру',
    modeEndlessStreak: 'Бесконечная серия',
    progressiveCluesTitle: 'Прогрессивные подсказки',
    cluePlaceholderStep1:
      'Шаг 1: Живые подсказки от ИИ (персонажи, лор, мемы фандома) генерируются на выбранном языке интерфейса.',
    searchLabel: 'Многоязычный поиск аниме (RU / UA / EN / Romaji / JA)',
    searchPlaceholder: 'Введите название аниме на любом языке (мин. 2 символа)...',
    searching: 'Поиск...',
    noResults: 'Совпадений не найдено',
    selectedAnimeLabel: 'Выбранный ответ:',
    keyboardHint: '↑↓ навигация • Enter выбрать • Esc закрыть',
    clueStepLabel: 'Подсказка',
    generatingClues: 'ИИ генерирует 6 свежих подсказок для нового раунда...',
    startRoundBtn: 'Начать раунд',
    guessBtn: 'Угадать',
    skipBtn: 'Следующая подсказка (Пропустить)',
    giveUpBtn: 'Сдаться',
    wrongGuessesTitle: 'Предыдущие попытки в этом раунде:',
    wonTitle: 'Победа! Вы угадали аниме!',
    lostTitle: 'Раунд проигран — серия сброшена',
    earnedPointsLabel: 'Получено очков',
    allCluesTitle: 'Все 6 подсказок этого раунда',
    remainingCluesTitle: 'Нераскрытые подсказки',
    nextAnimeBtn: 'Следующее аниме',
    authPromptTitle: 'Войдите, чтобы начать игру',
    authPromptDesc:
      'Соло-режим сохраняет вашу текущую серию (Streak), рекорд и MMR-рейтинг в Redis и PostgreSQL.',
    profileTitle: 'Профиль игрока',
    profileSubtitle: 'Настройте аватар, никнейм, био и витрину коллекционных карт.',
    avatarUploadBtn: 'Загрузить файл',
    avatarUrlBtn: 'URL картинки',
    avatarUrlPlaceholder: 'Вставьте прямую ссылку https://...',
    avatarApplyBtn: 'Применить',
    avatarHint: 'JPG, PNG или WEBP до 3 МБ',
    nicknameLabel: 'Никнейм (3–24 символа)',
    nicknamePlaceholder: 'Введите уникальный никнейм...',
    bioLabel: 'О себе (Био)',
    bioPlaceholder: 'Расскажите о любимых жанрах или тайтлах (до 250 символов)...',
    saveChangesBtn: 'Сохранить изменения',
    savingBtn: 'Сохранение...',
    profileSavedToast: 'Профиль успешно обновлён!',
    avatarSavedToast: 'Аватар успешно обновлён!',
    statsSectionTitle: 'Игровая статистика',
    statRating: 'Рейтинг MMR',
    statMaxStreak: 'Макс. серия',
    statCurrentStreak: 'Текущая серия',
    statGamesPlayed: 'Сыграно игр',
    statWinRate: 'Процент побед',
    statWinsCount: 'побед',
    favAnimeSectionTitle: 'Любимые аниме',
    favAnimeSectionSubtitle: 'До 5 тайтлов на вашей персональной витрине',
    addAnimeSlotBtn: 'Добавить аниме',
    favCharsSectionTitle: 'Любимые персонажи',
    favCharsSectionSubtitle: 'До 5 персонажей с портретами из AniList',
    addCharSlotBtn: 'Добавить персонажа',
    removeSlotTitle: 'Удалить из слота',
    modalSearchAnimeTitle: 'Выберите любимое аниме',
    modalSearchAnimePlaceholder: 'Поиск аниме на русском, украинском, английском или ромадзи...',
    modalSearchCharTitle: 'Выберите любимого персонажа',
    modalSearchCharPlaceholder: 'Введите имя персонажа (напр. Lelouch, Killua, Frieren)...',
    modalCloseBtn: 'Закрыть',
    settingsTitle: 'Настройки',
    settingsSubtitle: 'Комфортная тема оформления, громкость звука для опенингов и приватность.',
    settingsLangSectionTitle: 'Язык интерфейса и подсказок ИИ',
    settingsLangSectionDesc: 'Определяет язык меню, поиска и генерации 6 подсказок в игре.',
    settingsThemeSectionTitle: 'Тема оформления (Комфорт для глаз)',
    settingsThemeSectionDesc: 'Все темы созданы без слепяще-белого фона для долгих игровых сессий.',
    themeMidnightName: 'Sumi Ink',
    themeMidnightDesc: 'Тёплая угольная тушь (#0E0E0D) с акцентом киновари (по умолчанию)',
    themeObsidianName: 'Charcoal Print',
    themeObsidianDesc: 'Чуть более мягкий графитовый тон (#111110)',
    themeSakuraName: 'Urushi Lacquer',
    themeSakuraDesc: 'Тёплый лаковый тёмный оттенок с акцентом киновари (#141110)',
    themeParchmentName: 'Archival Washi',
    themeParchmentDesc: 'Тёплая японская бумага (#ECE7DC) без бликов с тёмной тушью',
    settingsAudioSectionTitle: 'Звук',
    settingsAudioSectionDesc: 'Глобальная громкость и отключение звука, синхронизированные с плеером опенингов в Соло и Онлайн-режиме.',
    settingsAudioVolumeLabel: 'Громкость плеера',
    settingsAudioMuteBtn: 'Выключить звук',
    settingsAudioUnmuteBtn: 'Включить звук',
    settingsAudioMutedTag: 'БЕЗ ЗВУКА',
    settingsAudioIosHint: 'На iOS Safari уровень громкости регулируется аппаратными кнопками устройства; переключатель отключения звука работает всегда.',
    settingsPrivacySectionTitle: 'Приватность профиля',
    settingsPrivacySectionDesc: 'Управляйте тем, какую информацию видят другие игроки в вашем профиле.',
    privacyPublicProfileLabel: 'Публичный профиль',
    privacyPublicProfileDesc: 'Разрешить другим игрокам просматривать вашу страницу профиля',
    privacyShowStatsLabel: 'Показывать игровую статистику',
    privacyShowStatsDesc: 'Отображать ваш рейтинг, серии, количество игр и процент побед',
    privacyShowFavoritesLabel: 'Показывать витрину карт',
    privacyShowFavoritesDesc: 'Отображать закреплённые коллекционные карты в вашем публичном профиле',
    settingsSavedToast: 'Настройки сохранены!',
    navPlayTogether: 'Играть вместе',
    navFriends: 'Друзья',
    navLobby: 'Лобби',
    mpModalTitle: 'Играть вместе',
    mpTabCreate: 'Создать лобби',
    mpTabJoin: 'Присоединиться',
    mpModeLabel: 'Режим игры',
    mpModeText: 'Текстовые подсказки',
    mpModeTextHint: '15с / подсказка',
    mpModeImage: 'Угадывание по картинкам',
    mpModeImageHint: '10с / картинка',
    mpImageCategoryLabel: 'Категория изображений',
    mpRoundsLabel: 'Количество раундов',
    mpMaxPlayersLabel: 'Макс. игроков',
    mpStepTimeLabel: 'Таймер шага (сек)',
    mpClueLangLabel: 'Язык подсказок',
    mpCreateBtn: 'Создать лобби',
    mpCreatingBtn: 'Создание...',
    mpCodeLabel: 'Код комнаты (6 символов)',
    mpCodePlaceholder: 'Напр. K7M9PX',
    mpJoinBtn: 'Присоединиться',
    mpJoiningBtn: 'Подключение...',
    mpConnectingSocket: 'Подключение к серверу...',
    mpLobbyRoomCode: 'Код комнаты',
    mpCopyCode: 'Копировать код',
    mpCopyLink: 'Копировать ссылку',
    mpCopied: 'Скопировано!',
    mpInviteFriendsBtn: 'Пригласить друзей',
    mpInviteBtn: 'Пригласить',
    mpInvitedBtn: 'Приглашён!',
    mpNoFriendsToInvite: 'Пока нет друзей. Добавьте их в меню «Друзья»!',
    mpPlayersTitle: 'Игроки',
    mpHostBadge: 'Хост',
    mpYouBadge: 'Вы',
    mpOnlineLabel: 'Онлайн',
    mpOfflineLabel: 'Офлайн',
    mpReconnectingLabel: 'Переподключение...',
    mpKickBtn: 'Исключить',
    mpRulesTitle: 'Правила лобби',
    mpRulesHostHint: 'Вы можете менять правила до начала игры',
    mpRulesGuestHint: 'Только хост может менять правила',
    mpStartGameBtn: 'Начать игру',
    mpWaitingForHost: 'Ожидаем, пока хост начнёт игру...',
    mpLeaveLobbyBtn: 'Выйти из лобби',
    mpSecondsShort: 'с',
    mpRoundLabel: 'Раунд',
    mpStepTimerLabel: 'До следующего шага',
    mpFinalStepTimerLabel: 'Конец раунда через',
    mpScoreboardTitle: 'Счёт',
    mpWinsShort: 'поб.',
    mpPtsShort: 'очк.',
    mpNextClueVoteBtn: 'Следующая подсказка',
    mpSkipRoundVoteBtn: 'Пропустить раунд',
    mpVotedState: 'Голос учтён',
    mpRaceHint: 'Кто первый угадает правильно — мгновенно выигрывает раунд!',
    mpPreparingRound: 'Подготовка раунда',
    mpRoundWinnerTitle: 'Победитель раунда!',
    mpGuessedAtStepPrefix: 'Угадал на шаге',
    mpNoOneGuessed: 'Никто не успел угадать!',
    mpNextRoundCountdownPrefix: 'Следующий раунд через',
    mpFinalResultsCountdownPrefix: 'Финальные результаты через',
    mpHostNextRoundBtn: 'Следующий раунд сейчас',
    mpHostFinishNowBtn: 'Показать итоги',
    mpFinalPodiumTitle: 'Финальный пьедестал',
    mpFinalSubtitle: 'Матч завершён! Вот итоги вечеринки.',
    mpPlayAgainBtn: 'Сыграть ещё раз',
    mpWaitingHostRestart: 'Ожидаем, пока хост перезапустит лобби...',
    mpClueHard: 'СЛОЖНО',
    mpClueMedium: 'СРЕДНЕ',
    mpClueEasy: 'ЛЕГКО',
    mpInviteReceivedTitle: 'Приглашение в лобби!',
    mpInviteFromSuffix: 'приглашает вас в игру',
    mpInviteJoinBtn: 'Присоединиться',
    mpInviteDismissBtn: 'Отклонить',
    mpPendingInviteLogin: 'Войдите в аккаунт, чтобы автоматически войти в лобби',
    mpErrInvalidCode: 'Введите корректный 6-символьный код комнаты.',
    mpErrLobbyNotFound: 'Лобби с таким кодом не найдено или уже закрыто.',
    mpErrLobbyFull: 'Это лобби уже заполнено.',
    mpErrGameAlreadyStarted: 'Игра в этом лобби уже началась.',
    mpErrGuessCooldown: 'Подождите 1.5 секунды перед следующей попыткой.',
    mpErrKicked: 'Хост исключил вас из лобби.',
    mpErrRoundFailed: 'Не удалось подготовить раунд. Попробуйте ещё раз.',
    mpErrDisconnected: 'Нет соединения с сервером. Попробуйте через секунду.',
    mpErrHostOnly: 'Это действие доступно только хосту лобби.',
    mpErrRoundNotActive: 'Раунд сейчас не активен.',
    mpErrAlreadySolved: 'Вы уже отгадали этот раунд.',
    mpErrGeneric: 'Произошла ошибка. Попробуйте ещё раз.',
    friendsTitle: 'Друзья',
    friendsTabList: 'Список друзей',
    friendsTabRequests: 'Запросы',
    friendsTabSearch: 'Поиск игроков',
    friendsEmptyList: 'Ваш список друзей пуст. Найдите игроков во вкладке «Поиск»!',
    friendsIncomingTitle: 'Входящие запросы',
    friendsOutgoingTitle: 'Отправленные запросы',
    friendsNoIncoming: 'Нет входящих запросов в друзья.',
    friendsNoOutgoing: 'Нет отправленных запросов.',
    friendsAcceptBtn: 'Принять',
    friendsDeclineBtn: 'Отклонить',
    friendsCancelBtn: 'Отменить',
    friendsRemoveBtn: 'Удалить',
    friendsViewProfileBtn: 'Профиль',
    friendsInviteLobbyBtn: 'В лобби',
    friendsAddBtn: 'Добавить в друзья',
    friendsPendingBadge: 'Запрос отправлен',
    friendsAlreadyBadge: 'В друзьях',
    friendsSearchPlaceholder: 'Введите никнейм игрока (мин. 2 символа)...',
    friendsSearchHint: 'Введите минимум 2 символа для поиска игроков.',
    friendsSearchEmpty: 'Игроков с таким никнеймом не найдено.',
    friendsAutoAcceptedToast: 'Запрос автоматически принят — теперь вы друзья!',
    userProfileTitle: 'Профиль игрока',
    userProfileMemberSince: 'В игре с',
    userProfilePrivateTitle: 'Приватный профиль',
    userProfilePrivateDesc: 'Этот игрок ограничил доступ к профилю. Добавьте его в друзья, чтобы видеть статистику и избранное.',
    userProfileStatsHidden: 'Игрок скрыл игровую статистику.',
    userProfileFavoritesHidden: 'Игрок скрыл витрину любимых аниме и персонажей.',
    userProfileNoFavorites: 'Пока пусто.',
    userProfileNoBio: 'Игрок ещё не добавил описание.',
    userProfileLoadError: 'Не удалось загрузить профиль.',
    navLeaderboard: 'Рейтинг',
    leaderboardTitle: 'Топ 100 игроков',
    leaderboardSubtitle: 'Лучшие знатоки аниме по живому рейтингу',
    leaderboardTabGlobal: 'Глобальный Топ 100',
    leaderboardTabFriends: 'Друзья',
    leaderboardRefreshBtn: 'Обновить',
    leaderboardColRank: 'Место',
    leaderboardColPlayer: 'Игрок',
    leaderboardColRating: 'Рейтинг',
    leaderboardColStreak: 'Макс. серия',
    leaderboardColWinRate: 'Победы',
    leaderboardEmptyGlobal: 'Таблица лидеров пока пуста. Сыграйте первый раунд!',
    leaderboardEmptyFriends: 'Добавьте друзей, чтобы соревноваться в рейтинге!',
    leaderboardFriendsAuthTitle: 'Войдите, чтобы увидеть рейтинг друзей',
    leaderboardFriendsAuthDesc: 'Сравнивайте свой рейтинг, серии и процент побед с друзьями.',
    leaderboardLoadError: 'Не удалось загрузить таблицу лидеров.',
    leaderboardRetryBtn: 'Попробовать снова',
    leaderboardMyRankLabel: 'Ваше место',
    leaderboardInTop100Badge: 'В Топ 100',
    leaderboardPointsToTop100Prefix: 'До Топ 100:',
    leaderboardPointsShort: 'очк.',
    leaderboardWinsShort: 'поб.',
    leaderboardGlobalRankLabel: 'Глобальный ранг',
    ratingTierBronze: 'Бронза',
    ratingTierSilver: 'Серебро',
    ratingTierGold: 'Золото',
    ratingTierPlatinum: 'Платина',
    ratingTierDiamond: 'Алмаз',
    ratingTierMaster: 'Мастер',
    ratingDeltaLabel: 'Рейтинг',
    ratingUnchangedSoloLobby: 'Соло-лобби: рейтинг не меняется (нужно 2+ игрока)',
    landingKicker: 'ARCHIVE // ANIME TRIVIA',
    landingHeadlineLead: 'Угадай аниме по следу, кадру или ',
    landingHeadlineAccent: 'одному намёку.',
    landingSubcopy:
      'Прогрессивные ИИ-подсказки, градированные фото-досье персонажей, пати-лобби в реальном времени и живой рейтинг Топ-100 — на украинском, английском и русском.',
    landingCtaPrimary: 'Начать игру',
    landingCtaSecondary: 'Войти в аккаунт',
    landingMetaFranchises: 'Франшиз в архиве',
    landingMetaClues: 'Подсказок на раунд',
    landingMetaFrames: 'Кадров досье',
    landingMetaMode: 'Пати-лобби',
    landingPreviewFileTag: 'FILE // 0419 · TEXT DEDUCTION',
    landingPreviewStepTag: 'STEP 02 / 06',
    landingPreviewClue1:
      'Самопровозглашённый безумный учёный случайно превращает микроволновку в Акихабаре в прибор для отправки сообщений в прошлое.',
    landingPreviewClue2:
      '«El Psy Kongroo» — фраза, которой главный герой завершает вымышленные звонки, пытаясь спасти друзей сквозь мировые линии.',
    landingPreviewMatchedLabel: 'СОВПАДЕНИЕ ПОДТВЕРЖДЕНО',
    landingContactHeader: 'CONTACT SHEET // 04 FRAMES',
    landingContactStamp: 'ДОСЬЕ',
    landingFeature1Title: 'Чат-подсказки',
    landingFeature1Desc:
      'Шесть прогрессивных подсказок от тонкого лора до прямых намёков в формате живого диалога.',
    landingFeature2Title: 'Фото-досье',
    landingFeature2Desc:
      'Четыре градированных кадра персонажей — от редких второстепенных лиц до культовых героев.',
    landingFeature3Title: 'Пати-лобби',
    landingFeature3Desc:
      'Комнаты реального времени с друзьями: общий таймер, гонка за первый верный ответ и быстрые инвайты.',
    landingFeature4Title: 'Топ-100 рейтинг',
    landingFeature4Desc:
      'Соревновательная ELO-система, ранговые лиги, серии побед и личная витрина любимых тайтлов.',
    landingFooterTagline: 'Архивная дедукция для знатоков аниме.',
    landingFooterCta: 'Создать аккаунт',
    authBackToHome: 'На главную',
    authKickerLogin: 'AUTH // ACCESS DOSSIER',
    authKickerRegister: 'AUTH // NEW CHALLENGER',
    authKickerVerify: 'AUTH // EMAIL VERIFICATION',
    authKickerReset: 'AUTH // RECOVERY PROTOCOL',
    authTitleLogin: 'Вход в архив',
    authTitleRegister: 'Регистрация игрока',
    authTitleVerify: 'Подтверждение почты',
    authTitleReset: 'Сброс пароля',
    authTabSignIn: 'Войти',
    authTabRegister: 'Регистрация',
    authLabelLogin: 'Email или никнейм',
    authPlaceholderLogin: 'username или you@example.com',
    authLabelPassword: 'Пароль',
    authForgotPassword: 'Забыли пароль?',
    authLabelUsername: 'Никнейм',
    authUsernameHint: '(3–20 символов, латиница/цифры/_)',
    authPlaceholderUsername: 'otaku_detective',
    authLabelEmail: 'Электронная почта',
    authPlaceholderEmail: 'challenger@example.com',
    authPlaceholderNewPassword: 'Мин. 8 символов: A-Z, a-z, 0-9',
    authPwMinLength: '8+ символов',
    authPwUpper: '1 заглавная буква',
    authPwLower: '1 строчная буква',
    authPwNumber: '1 цифра',
    authVerifyDescPrefix: 'Введите 6-значный код подтверждения, отправленный на ',
    authVerifyDescSuffix: '. Код действителен в течение 10 минут.',
    authLabelVerifyOtp: '6-значный код подтверждения',
    authForgotDesc:
      'Введите email вашего аккаунта — мы отправим 6-значный код для сброса пароля.',
    authResetDescPrefix: 'Введите 6-значный код из письма на ',
    authResetDescSuffix: ' и задайте новый пароль.',
    authLabelResetOtp: '6-значный код сброса',
    authLabelNewPassword: 'Новый пароль',
    authSubmitting: 'Подождите...',
    authSubmitLogin: 'Войти',
    authSubmitRegister: 'Создать аккаунт',
    authSubmitVerify: 'Подтвердить почту',
    authSubmitSendReset: 'Отправить код',
    authSubmitReset: 'Сохранить пароль',
    authSending: 'Отправка...',
    authResendInPrefix: 'Повторно через ',
    authResendCode: 'Отправить код ещё раз',
    authBackToSignIn: 'Назад ко входу',
    authOrDivider: 'или',
    authContinueGoogle: 'Продолжить с Google',
    authErrLoginShort: 'Введите корректный никнейм или email (мин. 3 символа).',
    authErrPasswordShort: 'Пароль должен содержать минимум 8 символов.',
    authErrUsernameLength: 'Никнейм должен содержать от 3 до 20 символов.',
    authErrUsernameChars:
      'Никнейм может содержать только латинские буквы, цифры и подчёркивания.',
    authErrInvalidEmail: 'Введите корректный адрес электронной почты.',
    authErrWeakPassword:
      'Пароль должен содержать минимум 8 символов, заглавную и строчную буквы и цифру.',
    authErrOtpInvalid: 'Введите корректный 6-значный код.',
    authErrRateLimit: 'Слишком много попыток. Подождите 60 секунд и повторите.',
    authErrGeneric: 'Произошла непредвиденная ошибка. Попробуйте ещё раз.',
    authInfoOtpSentPrefix: '6-значный код подтверждения отправлен на ',
    chatArchivistName: 'АРХИВИСТ',
    chatArchivistTag: 'ИИ ПОДСКАЗКИ',
    chatStepCounterPrefix: 'ШАГ',
    chatNewRoundBtn: 'Новый раунд',
    chatClueTagPrefix: 'ПОДСКАЗКА',
    chatTypingStatus: 'Архивист печатает...',
    chatWrongGuessStatus: 'Не совпало — попробуй ещё',
    chatWrongGuessFinalStatus: 'Не совпало — попытки исчерпаны',
    chatCorrectGuessStatus: 'Точное совпадение!',
    chatSkippedNotice: 'Открыта следующая подсказка',
    chatVerdictWonStamp: 'УГАДАНО',
    chatVerdictLostStamp: 'РАСКРЫТО',
    chatVerdictStepsLabel: 'Шагов',
    chatNextClueShortBtn: 'След. подсказка',
    chatSendGuessAria: 'Отправить ответ',
    chatInputPlaceholder: 'Введите название аниме...',
    chatYourGuessTag: 'ВАША ПОПЫТКА',
    chatUnrevealedCluesToggle: 'Нераскрытые подсказки',
    chatErrStart: 'Не удалось начать раунд. Попробуйте ещё раз.',
    chatErrLangSync: 'Не удалось обновить подсказки на выбранном языке.',
    chatErrGuess: 'Не удалось отправить ответ.',
    chatErrSkip: 'Не удалось открыть следующую подсказку.',
    chatErrGiveUp: 'Не удалось завершить раунд.',
    newRoundPenaltyBadge: '-10',
    newRoundForfeitTooltip:
      'Перезапуск активного раунда засчитывается как поражение (-10 MMR и сброс серии)',
    newRoundForfeitConfirmPrompt:
      'Покинуть текущий раунд? Это засчитается как сдача (-10 MMR и сброс серии).',
    newRoundForfeitConfirmBtn: 'Сдаться (-10)',
    newRoundForfeitCancelBtn: 'Отмена',
    newRoundForfeitedNotice:
      'Предыдущий раунд завершён как поражение (-10 MMR, серия сброшена).',
    guessSendingStatus: 'Проверяем...',
    imgFrameCounterPrefix: 'КАДР',
    imgNextFrameBtn: 'Следующий кадр',
    imgContactSheetLabel: 'КОНТАКТНЫЙ ЛИСТ // 35MM',
    imgClickToRevealHint: 'Открыть кадр',
    imgPrevFrameAria: 'Предыдущий кадр',
    imgNextFrameAria: 'Следующий кадр',
    imgNewRoundBtn: 'Новый раунд',
    imgDossierReadyTag: 'ДОСЬЕ ПЕРСОНАЖЕЙ // 04 КАДРА',
    imgAttemptsLabel: 'Попытки',
    imgErrStart: 'Не удалось начать раунд. Попробуйте ещё раз.',
    imgErrNext: 'Не удалось открыть следующий кадр.',
    imgErrGuess: 'Не удалось отправить ответ.',
    imgErrSurrender: 'Не удалось завершить раунд.',
    imgSearchClearAria: 'Очистить поиск',
    mpPartyAttemptMiss: 'мимо',
    mpVoteNextDividerPrefix: 'Голос за следующую подсказку:',
    mpVoteSkipDividerPrefix: 'Голос за пропуск раунда:',
    mpPartyActivityLabel: 'АКТИВНОСТЬ КОМНАТЫ',
    mpPartyNoAttempts: 'Пока нет попыток в этом раунде',
    mpWinnerStamp: 'ПЕРВЫЙ УГАДАЛ',
    mpTimeoutStamp: 'ВРЕМЯ ВЫШЛО',
    mpFinalTablePlace: 'МЕСТО',
    mpFinalTableScore: 'ОЧКИ',
    mpFinalTableWins: 'РАУНДЫ',
    mpFinalTableRating: 'РЕЙТИНГ',
    mpClueLangHint: 'Язык генерации подсказок для этой комнаты',
    mpLobbyTicketKicker: 'КОД КОМНАТЫ',
    mpLobbyManifestoKicker: 'РЕГЛАМЕНТ МАТЧА',
    mpLobbyRosterKicker: 'СОСТАВ КОМНАТЫ',
    mpLobbyAlreadyInRoom: 'В комнате',
    lbKicker: 'РЕЙТИНГ // ТОП-100',
    lbTabGlobalShort: 'Глобальный',
    lbTop3Label: 'ТРОЙКА ЛИДЕРОВ',
    lbTableLabel: 'ТАБЛИЦА // #04—#100',
    friendsKicker: 'КОНТАКТЫ // СОЦИАЛЬНОЕ',
    profileDossierKicker: 'ДОСЬЕ ИГРОКА',
    profileRankLabel: 'РАНГ',
    profileRatingShort: 'РЕЙТИНГ',
    profileTierLabel: 'ЛИГА',
    profileEditIdentityTitle: 'ПРОФИЛЬ И БИО',
    settingsKicker: 'СИСТЕМА // НАСТРОЙКИ',
    profileErrNicknameLength: 'Никнейм должен содержать от 3 до 24 символов.',
    profileErrUpdate: 'Не удалось обновить профиль.',
    profileErrAvatarUpload: 'Не удалось загрузить аватар.',
    profileErrAvatarUrl: 'Некорректный URL аватара.',
    profileErrFavUpdate: 'Не удалось обновить витрину избранного.',
    mpModalKicker: 'ПАТИ-ЛОББИ // ОНЛАЙН',
    profileSearchAnimeKicker: 'АРХИВ // ПОИСК АНИМЕ',
    profileSearchCharKicker: 'ANILIST // ПОИСК ПЕРСОНАЖА',
    // Opening Guessing Mode (RU)
    navOpenings: 'Опенинги',
    navShortOpenings: 'Опенинги',
    opKicker: 'АРХИВ // ОПЕНИНГИ',
    opDeckTag: 'ДЕКА // АУДИО-АРХИВ',
    opReadyTag: 'КАССЕТА // 04 СЕГМЕНТА (0–15С)',
    opEmptyPrompt:
      'Угадай аниме-франшизу по отрывкам опенинга: 0–2с, 2–5с, 5–10с и 10–15с. Чем быстрее — тем выше рейтинг.',
    opStartBtn: 'Начать раунд',
    opNextRoundBtn: 'Следующий опенинг',
    opNewRoundBtn: 'Новый раунд',
    opUnlockNextBtn: 'Открыть следующий отрывок',
    opSurrenderBtn: 'Сдаться',
    opPlayBtn: 'Слушать',
    opPauseBtn: 'Пауза',
    opReplayUnlockedBtn: 'Сначала (0–{end}с)',
    opReplaySegmentBtn: 'Отрывок ({start}–{end}с)',
    opFullTrackUnlocked: 'ПОЛНЫЙ ТРЕК РАЗБЛОКИРОВАН',
    opAutoplayBlockedCta: 'Включить звук и слушать',
    opBufferingLabel: 'БУФЕРИЗАЦИЯ АУДИО...',
    opPreloadingLabel: 'ЗАГРУЗКА ТРЕКА...',
    opAudioErrorLabel: 'Не удалось загрузить аудио. Попробуйте ещё раз.',
    opVolumeLabel: 'Громкость',
    opMuteAria: 'Выключить звук',
    opUnmuteAria: 'Включить звук',
    opSegmentLocked: 'ЗАКРЫТО',
    opSegmentActive: 'АКТИВНО',
    opSegmentUnlocked: 'ОТКРЫТО',
    opSongLabel: 'Трек',
    opArtistLabel: 'Исполнитель',
    opUnknownArtist: 'Неизвестный исполнитель',
    opTierShort1: '0–2с',
    opTierShort2: '2–5с',
    opTierShort3: '5–10с',
    opTierShort4: '10–15с',
    opErrStart: 'Не удалось начать аудио-раунд. Попробуйте ещё раз.',
    opErrNext: 'Не удалось открыть следующий сегмент.',
    opErrGuess: 'Не удалось проверить ответ.',
    opErrSurrender: 'Не удалось завершить раунд.',
    opErrAlreadyGuessed: 'Вы уже называли это аниме в текущем раунде.',
    opErrNoActiveSession: 'Активный раунд не найден. Начните новый раунд.',
    opErrRoundEnded: 'Этот раунд уже завершён. Начните новый раунд.',
    opErrAllSegmentsUnlocked: 'Все 4 отрывка (0–15с) уже открыты.',
    opErrNoOpeningsAvailable: 'Каталог опенингов временно недоступен. Попробуйте позже.',
    opAudioTiersAria: 'Аудио-сегменты',
    opRetryAudioAria: 'Повторить загрузку аудио',
    opUnknownTitle: 'Неизвестно',
    opAnimeFallbackPrefix: 'Аниме',
    navMainAria: 'Главная навигация',
    navMobileAria: 'Мобильная навигация',
    navSoloModesLabel: 'Соло-режимы',
    navSocialRankedLabel: 'Вместе и рейтинг',
    navModesMenuAria: 'Выбор режима игры',
    navLanguageAria: 'Язык интерфейса',
    navAccountMenuAria: 'Меню профиля',
    verifyNoticeAria: 'Уведомление о подтверждении почты',
    pendingRequestsAria: 'новых запросов',
    mpModeOpening: 'Опенинги',
    mpModeOpeningHint: '4 отрывка • 0–15с',
    mpOpeningPreloadTitle: 'СИНХРОНИЗАЦИЯ АУДИО',
    mpOpeningPreloadSub: 'Буферизуем опенинг перед стартом таймера...',
    mpVoteNextTierBtn: 'Следующий отрывок',
    mpVoteNextTierDividerPrefix: 'Голос за следующий отрывок:',
    landingFeature5Title: 'Опенинги (Аудио)',
    landingFeature5Desc:
      'Узнавай культовые опенинги за 2, 5, 10 или 15 секунд в соло или синхронно с друзьями.',
    // Comment Guessing Mode (RU)
    navComments: 'Комментарии',
    navShortComments: 'Комменты',
    cmKicker: 'АРХИВ // ОТЗЫВЫ SHIKIMORI',
    cmModeTitle: 'Угадай по комментариям',
    cmReadyTag: 'ТРЕД // 05 ЭТАПОВ (ОТ ХЕЙТА ДО ВОСТОРГА)',
    cmEmptyPrompt:
      'Угадай аниме по реальным отзывам зрителей: от жёсткого хейта (1) до восторга (4), а на 5-м этапе снимаются все чёрные цензурные плашки.',
    cmLangPill: 'RU',
    cmLangTooltip: 'Оригинальные русскоязычные комментарии Shikimori без перевода',
    cmStartBtn: 'Начать раунд',
    cmNextRoundBtn: 'Следующий тред',
    cmNewRoundBtn: 'Новый раунд',
    cmUnlockNextBtn: 'Следующий комментарий',
    cmUnlockFinalBtn: 'Снять цензуру (Этап 5)',
    cmSurrenderBtn: 'Сдаться',
    cmStage1: 'Хейт',
    cmStage2: 'Скепсис',
    cmStage3: 'Позитив',
    cmStage4: 'Восторг',
    cmStage5: 'Без цензуры',
    cmStageShort1: '01 ХЕЙТ',
    cmStageShort2: '02 СКЕПСИС',
    cmStageShort3: '03 ХОРОШО',
    cmStageShort4: '04 ВОСТОРГ',
    cmStageShort5: '05 ОТКРЫТО',
    cmRedactedAria: 'Скрытое слово',
    cmUnredactedBannerTitle: 'ЭТАП 05 // ПОСЛЕДНИЙ ШАНС',
    cmUnredactedBannerSub: 'Все скрытые названия и имена раскрыты во всех 4 комментариях.',
    cmStagesAria: 'Этапы раскрытия комментариев',
    cmOriginalTitlePrefix: 'ОРИГИНАЛ',
    cmYearLabel: 'ГОД',
    cmErrStart: 'Не удалось начать раунд. Попробуйте ещё раз.',
    cmErrNext: 'Не удалось открыть следующий этап.',
    cmErrGuess: 'Не удалось проверить ответ.',
    cmErrSurrender: 'Не удалось завершить раунд.',
    cmErrAlreadyGuessed: 'Вы уже называли это аниме в этом раунде.',
    cmErrNoActiveSession: 'Активный раунд не найден. Начните новый раунд.',
    cmErrRoundEnded: 'Этот раунд уже завершён. Начните новый раунд.',
    cmErrAllStagesUnlocked: 'Все 5 этапов уже открыты.',
    cmErrNoCommentsAvailable:
      'База комментариев пока пуста. Запустите скрипт синхронизации.',
    mpModeComments: 'Комментарии',
    mpModeCommentsHint: '5 этапов • RU отзывы',
    mpVoteNextCommentBtn: 'Следующий комментарий',
    mpVoteUnredactBtn: 'Снять цензуру',
    mpVoteNextCommentDividerPrefix: 'Голос за следующий этап:',
    landingFeature6Title: 'Угадай по комментариям',
    landingFeature6Desc:
      '4 реальных отзыва от жёсткого хейта до восторга с закрашенными спойлерами и 5-й этап без цензуры.',
    landingFeatureCardsTitle: 'Коллекционные карты',
    landingFeatureCardsDesc:
      'Получай бустер-паки за победы, открывай 3-карточные дропы от E до нефритовых SSS и собирай коллекцию.',
    landingFeatureSocialTitle: 'Друзья и витрина',
    landingFeatureSocialDesc:
      'Добавляй друзей, отправляй мгновенные инвайты в лобби и закрепляй 6 лучших карт в своём профиле.',
    landingModesHeading: 'Режимы и системы игры',
    landingModesBadge: '08 МОДУЛЕЙ',
    landingPreviewTabClues: 'Подсказки',
    landingPreviewTabFrames: 'Кадры',
    landingPreviewTabCards: 'Карты',
    navInventory: 'Инвентарь',
    navShortInventory: 'Карты',
    packTierCommon: 'Обычный',
    packTierSilver: 'Серебряный',
    packTierGold: 'Золотой',
    packTierDiamond: 'Алмазный',
    packTierJade: 'Нефритовый',
    packTypeAnime: 'Аниме',
    packTypeCharacter: 'Персонажи',
    cardTypeAnime: 'Аниме',
    cardTypeCharacter: 'Персонаж',
    packUnitLabel: 'Пак',
    packCardsCountLabel: '3 карты',
    packJadeGuaranteeTag: 'Гарантия SSS',
    rarityLabelSSS: 'SSS • Императорская',
    rarityLabelSS: 'SS • Платиновая',
    rarityLabelS: 'S • Золотая',
    rarityLabelA: 'A • Багряная',
    rarityLabelB: 'B • Кобальтовая',
    rarityLabelC: 'C • Бронзовая',
    rarityLabelD: 'D • Стальная',
    rarityLabelE: 'E • Графитовая',
    invKicker: 'АРХИВ // ХРАНИЛИЩЕ КАРТ',
    invTitle: 'Инвентарь',
    invSubtitle: 'Открывайте полученные бустер-паки и просматривайте свою коллекцию карт.',
    invTabPacks: 'Паки',
    invTabCards: 'Карты',
    invTotalPacksLabel: 'Закрытых паков',
    invUniqueCardsLabel: 'Уникальных карт',
    invOpenPackBtn: 'Открыть пак',
    invOpeningPackBtn: 'Открытие...',
    invPacksEmptyTitle: 'Нет закрытых паков',
    invPacksEmptyDesc:
      'Побеждайте в раундах любого режима (Тексты, Фото-досье, Опенинги, Комментарии или Онлайн), чтобы получать коллекционные паки.',
    invFilterAll: 'Все',
    invFilterTypeLabel: 'Тип',
    invFilterRarityLabel: 'Редкость',
    invSortLabel: 'Сортировка',
    invSortRarity: 'По редкости',
    invSortCount: 'По количеству',
    invSortNewest: 'Сначала новые',
    invSearchPlaceholder: 'Поиск среди ваших открытых карт...',
    invSearchClearAria: 'Очистить поиск',
    invCardsEmptyTitle: 'Коллекция пока пуста',
    invCardsEmptyDesc: 'Откройте свой первый пак во вкладке «Паки», чтобы получить карты.',
    invCardsEmptyFilteredTitle: 'Карты не найдены',
    invCardsEmptyFilteredDesc: 'Попробуйте изменить фильтры или поисковый запрос.',
    invResetFiltersBtn: 'Сбросить фильтры',
    invPagePrev: 'Назад',
    invPageNext: 'Далее',
    invPaginationLabel: 'Страница',
    invErrLoadPacks: 'Не удалось загрузить ваши паки.',
    invErrLoadCards: 'Не удалось загрузить коллекцию карт.',
    invErrOpenPack: 'Не удалось открыть пак. Попробуйте ещё раз.',
    invRetryBtn: 'Повторить',
    packModalKicker: 'РАСПАКОВКА // 3 КАРТЫ',
    packModalTapHint: 'Нажмите на каждую карту, чтобы перевернуть и открыть её',
    packModalOpeningStatus: 'Снимаем печать пака...',
    packModalCardBackAria: 'Перевернуть карту',
    packModalNewBadge: 'НОВАЯ',
    packModalRevealAllBtn: 'Открыть все',
    packModalOpenAnotherBtn: 'Открыть ещё один',
    packModalRemainingLabel: 'Осталось:',
    packModalAllRevealedLabel: 'Все 3 карты сохранены в ваш инвентарь',
    packDropPrefix: 'Выпал:',
    packDropGoInventoryBtn: 'В инвентарь',
    packDropDismissAria: 'Закрыть уведомление о дропе',
    showcaseSectionTitle: 'Витрина карт',
    showcaseSectionSubtitle: 'До 6 открытых карт из вашего инвентаря в публичном профиле',
    showcaseEditBtn: 'Редактировать витрину',
    showcaseEmptyOwn: 'Витрина пуста. Закрепите до 6 открытых карт из вашей коллекции.',
    showcaseEmptyPublic: 'Игрок ещё не закрепил карты на витрине.',
    showcaseHiddenNotice: 'Витрина карт скрыта настройками приватности.',
    showcaseSlotLabel: 'Слот',
    showcaseSlotEmptyLabel: 'Пустой слот',
    showcaseEditorKicker: 'ПРОФИЛЬ // ВИТРИНА КАРТ',
    showcaseEditorTitle: 'Редактировать витрину',
    showcaseEditorSubtitle: 'Выберите слот и назначьте любую открытую карту из вашего инвентаря (до 6).',
    showcaseEditorSlotsLabel: 'Слоты витрины (01–06)',
    showcaseEditorClearSlotAria: 'Очистить слот',
    showcaseEditorClearAllBtn: 'Очистить всё',
    showcaseEditorSaveBtn: 'Сохранить витрину',
    showcaseEditorSavingBtn: 'Сохранение...',
    showcaseEditorSavedToast: 'Витрина карт обновлена!',
    showcaseEditorErrSave: 'Не удалось сохранить витрину карт.',
    showcaseEditorPinnedTag: 'Слот',
    showcaseEditorSlotSelectedHint: 'Назначение в слот',
    showcaseEditorNoOwnedCards: 'У вас ещё нет открытых карт. Откройте паки в Инвентаре.',
    showcaseGoToInventoryBtn: 'Перейти в инвентарь',
  },
};

const STORAGE_KEY = 'anime_guesser_lang';

interface LanguageContextValue {
  lang: AppLanguage;
  setLang: (next: AppLanguage) => void;
  t: TranslationDictionary;
}

const LanguageContext = createContext<LanguageContextValue | undefined>(undefined);

function getInitialLanguage(): AppLanguage {
  if (typeof window === 'undefined') {
    return 'en';
  }
  const saved = window.localStorage.getItem(STORAGE_KEY);
  if (saved === 'uk' || saved === 'en' || saved === 'ru') {
    return saved;
  }
  const browserLang = window.navigator.language.toLowerCase();
  if (browserLang.startsWith('uk')) return 'uk';
  if (browserLang.startsWith('ru')) return 'ru';
  return 'en';
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<AppLanguage>(getInitialLanguage);

  const setLang = (next: AppLanguage) => {
    setLangState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage quota errors
    }
  };

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const value = useMemo<LanguageContextValue>(
    () => ({
      lang,
      setLang,
      t: TRANSLATIONS[lang],
    }),
    [lang],
  );

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return ctx;
}
