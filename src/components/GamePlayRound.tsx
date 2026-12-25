import React, { useState, useMemo } from 'react';
import { Category, CulturalItem, RoundGuess, Difficulty, GameMode } from '../types';
import { CATEGORY_THEMES } from '../config/themes';
import { 
  ZoomIn, HelpCircle, ChevronsLeft, ChevronsRight, 
  Check, Tv, X, Lock, Swords, Copy
} from 'lucide-react';
import { sounds } from '../services/sound';
import { MultiplayerChallenge, buildChallengeUrl, copyToClipboard } from '../services/multiplayer';
import {
  generateEasyOptions,
  generateMultiplayerEasyOptionsForRound,
  generateQuirkyHint,
  usesTitleChoices,
  EasyDistractorSource,
  toEasyOptionKey,
} from '../services/choices';
import {
  BOOK_SLIDER_MAX,
  BOOK_SLIDER_TICKS,
  bookSliderPosToYear,
  bookYearToSliderPos,
  formatYear,
  formatYearRange,
  parseYearInput,
  stepYear,
} from '../services/yearFormat';
import { ImageZoomModal } from './ImageZoomModal';
import { BookCoverMask } from './BookCoverMask';
import { PixelCover } from './PixelCover';
import { RetroAdModal } from './RetroAdModal';

interface GamePlayRoundProps {
  item: CulturalItem;
  gameCategory?: Category;
  gameMode?: GameMode;
  difficulty: Difficulty;
  hintTokens: number;
  onUseHint: () => void;
  onSubmitGuess: (guess: RoundGuess) => void;
  easyLivePool?: EasyDistractorSource[];
  easyUsedCounts?: Readonly<Record<string, number>>;
  soloExcludeOptionKeys?: ReadonlySet<string>;
  soloSeenCheck?: (entry: EasyDistractorSource) => boolean;
  fallbackCatalogItems?: CulturalItem[];
  challenge?: MultiplayerChallenge | null;
  roundIndex?: number;
  priorRoundItems?: readonly CulturalItem[];
}

export const GamePlayRound: React.FC<GamePlayRoundProps> = ({
  item,
  gameCategory,
  gameMode = 'classic',
  difficulty,
  hintTokens,
  onUseHint,
  onSubmitGuess,
  easyLivePool,
  easyUsedCounts,
  soloExcludeOptionKeys,
  soloSeenCheck,
  fallbackCatalogItems,
  challenge,
  roundIndex,
  priorRoundItems,
}) => {
  const theme = CATEGORY_THEMES[item.category];
  const [minYear, maxYear] = theme.yearRange;
  const isBookCategory = item.category === 'books';
  const defaultYear =
    item.category === 'music'
      ? 1980
      : item.category === 'movies'
      ? 1995
      : item.category === 'books'
      ? 1950
      : 1800;
  const hasTitleChoices = usesTitleChoices(difficulty);
  const hasYearChoices = difficulty === 'easy';

  // Easy & Normal title choices computed once per round item & difficulty (never resets mid-round!)
  const easyOptions = useMemo(() => {
    if (!hasTitleChoices) return null;
    if (challenge && typeof roundIndex === 'number') {
      return generateMultiplayerEasyOptionsForRound(
        item,
        challenge,
        roundIndex,
        easyLivePool || [],
        fallbackCatalogItems || [],
        priorRoundItems || []
      );
    }
    return generateEasyOptions(item, easyLivePool || [], undefined, fallbackCatalogItems || [], {
      usedCounts: easyUsedCounts,
      excludeOptionKeys: soloExcludeOptionKeys,
      seenCheck: soloSeenCheck,
    });
  }, [
    item,
    hasTitleChoices,
    easyLivePool,
    easyUsedCounts,
    soloExcludeOptionKeys,
    soloSeenCheck,
    fallbackCatalogItems,
    challenge,
    roundIndex,
    priorRoundItems,
  ]);

  const initialYear = hasYearChoices && easyOptions ? easyOptions.years[0] : defaultYear;

  // Selected State
  const [selectedYear, setSelectedYear] = useState<number>(initialYear);
  const [yearInputText, setYearInputText] = useState<string>(formatYear(initialYear));
  const [typedGuess, setTypedGuess] = useState<string>('');
  const [selectedEasyId, setSelectedEasyId] = useState<string>('');
  
  // Hint State (strictly isolated per mounted round!)
  const [hasUsedHintInRound, setHasUsedHintInRound] = useState<boolean>(false);
  const [isAdModalOpen, setIsAdModalOpen] = useState<boolean>(false);
  const [isZoomOpen, setIsZoomOpen] = useState<boolean>(false);
  const [copiedChallengeLink, setCopiedChallengeLink] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const coarseStep =
    selectedYear < 1500 ? 100 : selectedYear < 1850 ? 25 : 10;

  const adjustYear = (delta: number) => {
    sounds.playTick();
    const nextYear = stepYear(selectedYear, delta, minYear, maxYear);
    setSelectedYear(nextYear);
    setYearInputText(formatYear(nextYear));
  };

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawVal = parseInt(e.target.value, 10);
    const val = isBookCategory ? bookSliderPosToYear(rawVal) : rawVal;
    setSelectedYear(val);
    setYearInputText(formatYear(val));
    sounds.playTick();
  };

  const handleYearInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw =
      minYear < 0
        ? e.target.value.replace(/[^0-9a-zA-Z\s-]/g, '').slice(0, 10)
        : e.target.value.replace(/\D/g, '').slice(0, 4);
    setYearInputText(raw);

    const parsed = parseYearInput(raw, minYear, maxYear);
    if (parsed !== null) {
      setSelectedYear(parsed);
    }
  };

  const commitTypedYear = (): number => {
    const parsed = parseYearInput(yearInputText, minYear, maxYear);
    if (parsed === null) {
      setYearInputText(formatYear(selectedYear));
      return selectedYear;
    }
    setSelectedYear(parsed);
    setYearInputText(formatYear(parsed));
    return parsed;
  };

  const parsedTypedPreview = parseYearInput(yearInputText, minYear, maxYear);
  const displaySubmitYear =
    !hasYearChoices && parsedTypedPreview !== null
      ? parsedTypedPreview
      : selectedYear;

  const handleUseFreeHint = () => {
    if (difficulty !== 'normal' || hasUsedHintInRound || hintTokens <= 0) return;
    sounds.playCoin();
    onUseHint();
    setHasUsedHintInRound(true);
  };

  const handleOpenAdForHint = () => {
    if (difficulty !== 'normal' || hasUsedHintInRound) return;
    sounds.playClick();
    setIsAdModalOpen(true);
  };

  const handleAdCompleted = () => {
    // Only unlocks the hint for THIS round; future rounds still require another ad!
    setHasUsedHintInRound(true);
  };

  const quirkyHints = generateQuirkyHint(item);
  const selectedEasyOption =
    hasTitleChoices && easyOptions
      ? easyOptions.identifications.find(o => o.label === selectedEasyId) || null
      : null;

  const handleSubmit = () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    sounds.playClick();

    const finalYear = hasYearChoices ? selectedYear : commitTypedYear();
    const finalGuessText = hasTitleChoices ? selectedEasyId : typedGuess.trim();
    const distractorChoices =
      hasTitleChoices && easyOptions
        ? easyOptions.identifications.filter(o => !o.isCorrect)
        : [];
    const shownDistractorKeys =
      distractorChoices.length > 0
        ? distractorChoices.map(o => toEasyOptionKey(o.title, o.creator))
        : undefined;
    const shownDistractors =
      distractorChoices.length > 0
        ? distractorChoices.map(o => ({
            category: o.category || item.category,
            title: o.title,
            creator: o.creator,
            ...(o.slug ? { slug: o.slug } : {}),
            ...(o.pageId ? { pageId: o.pageId } : {}),
            ...(o.image ? { image: o.image } : {}),
          }))
        : undefined;

    onSubmitGuess({
      yearGuess: finalYear,
      rawGuess: finalGuessText,
      hintsUsed: hasUsedHintInRound ? 1 : 0,
      isEasyChoice: hasTitleChoices,
      shownDistractorKeys,
      shownDistractors,
    });
  };

  return (
    <div className="w-full flex-1 max-w-4xl mx-auto px-3 sm:px-4 py-3 sm:py-4 flex flex-col items-center relative z-10 select-none">
      
      {/* Clean Round, Category Badge & Hint Action */}
      <div className="w-full flex flex-wrap items-center justify-between gap-2 mb-3 text-xs">
        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
          {typeof roundIndex === 'number' && (
            <span className="px-2 sm:px-2.5 py-1 bg-[#3a1b0b] border-2 border-[#fcd34d]/75 rounded text-[#fcd34d] font-pixel-title text-[9px] shadow whitespace-nowrap">
              {gameMode === 'forever'
                ? `ROUND ${roundIndex + 1}`
                : `ROUND ${roundIndex + 1}/5`}
            </span>
          )}

          <span className="px-2 sm:px-2.5 py-1 bg-[#2b1408] border-2 border-[#804a23] rounded text-[#ffe2a0] font-pixel-title text-[9px] whitespace-nowrap">
            {gameCategory === 'everything'
              ? `🎲 EVERYTHING • ${item.category.toUpperCase()}`
              : item.category.toUpperCase()}
          </span>

          {challenge && (
            <button
              type="button"
              onClick={() => {
                sounds.playCoin();
                copyToClipboard(buildChallengeUrl(challenge)).then(() => {
                  setCopiedChallengeLink(true);
                  setTimeout(() => setCopiedChallengeLink(false), 2000);
                });
              }}
              title="Copy Multiplayer Room Link"
              className="flex items-center gap-1 px-2 py-1.5 sm:py-1 bg-[#431f0a] hover:bg-[#5c2c0e] border border-[#b4692c] rounded text-[#fcd34d] font-pixel-title text-[8px] pixel-btn cursor-pointer whitespace-nowrap"
            >
              <Swords className="w-3 h-3 text-amber-300" />
              <span>#{challenge.id}</span>
              {copiedChallengeLink ? (
                <span className="text-emerald-300 flex items-center gap-0.5">
                  <Check className="w-2.5 h-2.5" /> Copied
                </span>
              ) : (
                <span className="text-amber-200/90 flex items-center gap-0.5">
                  <Copy className="w-2.5 h-2.5" /> Link
                </span>
              )}
            </button>
          )}
        </div>

        {/* Hints Button */}
        {difficulty === 'hard' ? (
          <span className="text-[9px] font-pixel-ui text-rose-400 bg-rose-950/80 px-2 py-1 border border-rose-700 rounded whitespace-nowrap">
            ⚔️ No Hints
          </span>
        ) : difficulty === 'easy' ? (
          <span className="text-[9px] font-pixel-ui text-emerald-300 bg-emerald-950/80 px-2 py-1 border border-emerald-700 rounded whitespace-nowrap">
            🌱 4 Options Mode
          </span>
        ) : hasUsedHintInRound ? (
          <span className="flex items-center gap-1 text-[9px] font-pixel-ui text-stone-400 bg-[#241107] px-2 py-1 border border-[#522b13] rounded whitespace-nowrap">
            <Lock className="w-3 h-3 text-amber-500" />
            <span>Hint Used (Max 1)</span>
          </span>
        ) : hintTokens > 0 ? (
          <button
            onClick={handleUseFreeHint}
            className="flex items-center gap-1 px-2.5 py-1.5 sm:py-1 bg-amber-700 hover:bg-amber-600 border border-amber-950 text-white font-pixel-title text-[9px] rounded pixel-btn cursor-pointer whitespace-nowrap"
          >
            <HelpCircle className="w-3 h-3 text-amber-200" />
            <span>FREE HINT (1 Left)</span>
          </button>
        ) : (
          <button
            onClick={handleOpenAdForHint}
            className="flex items-center gap-1 px-2.5 py-1.5 sm:py-1 bg-purple-700 hover:bg-purple-600 border border-purple-950 text-white font-pixel-title text-[9px] rounded pixel-btn cursor-pointer whitespace-nowrap"
          >
            <Tv className="w-3 h-3 text-purple-200 animate-pulse" />
            <span>WATCH AD FOR HINT</span>
          </button>
        )}
      </div>

      {/* Clue Banner */}
      {hasUsedHintInRound && (
        <div className="w-full pixel-parchment rounded p-2.5 mb-3 shadow text-[#3d2010] text-xs font-pixel-body animate-fadeIn">
          <div><strong className="font-pixel-title text-[9px] text-amber-900">🌾 Clue:</strong> {quirkyHints.riddle}</div>
          <div className="mt-1 font-mono font-bold text-[#5c2409]"><strong className="font-pixel-title text-[9px] text-purple-900">🪶 Mask:</strong> {quirkyHints.initials}</div>
        </div>
      )}

      {/* Main Grid: Clean, Centered & Responsive on Phones + Tablets */}
      <div className="w-full grid grid-cols-1 md:grid-cols-12 gap-4 sm:gap-5 items-center">
        
        {/* ================= ARTIFACT IMAGE ================= */}
        <div className="md:col-span-5 flex flex-col items-center">
          <div className="relative w-full max-w-[215px] min-[400px]:max-w-[245px] sm:max-w-[280px] md:max-w-[300px] flex items-center justify-center">
            
            {/* MUSIC (Pixelated Cover, NOT clickable!) */}
            {item.category === 'music' && (
              <div className="w-full aspect-square rounded p-2 bg-[#241135] border-4 border-[#5b2b64] shadow-2xl select-none cursor-default relative overflow-hidden">
                <PixelCover
                  imageUrl={item.image}
                  altText={item.title}
                  category={item.category}
                  targetTitle={item.title}
                  targetCreator={item.creator}
                  altTitles={item.altTitles}
                  altCreators={item.altCreators}
                  pixelWidth={34}
                  placeholderIcon="🎵"
                  placeholderBgClass="bg-[#180b24]"
                />
                <BookCoverMask isRevealed={false} />
              </div>
            )}

            {/* BOOKS (Pixelated Cover, NOT clickable!) */}
            {item.category === 'books' && (
              <div className="w-full aspect-[3/4] rounded p-2 bg-[#2b160b] border-4 border-[#613318] shadow-2xl select-none cursor-default relative overflow-hidden">
                <PixelCover
                  imageUrl={item.image}
                  altText={item.title}
                  category={item.category}
                  targetTitle={item.title}
                  targetCreator={item.creator}
                  altTitles={item.altTitles}
                  altCreators={item.altCreators}
                  pixelWidth={34}
                />
                <BookCoverMask isRevealed={false} />
              </div>
            )}

            {/* MOVIES (Pixelated Poster, NOT clickable!) */}
            {item.category === 'movies' && (
              <div className="w-full aspect-[2/3] rounded p-2 bg-[#240b12] border-4 border-[#6b1d2b] shadow-2xl select-none cursor-default relative overflow-hidden">
                <PixelCover
                  imageUrl={item.image}
                  altText={item.title}
                  category={item.category}
                  targetTitle={item.title}
                  targetCreator={item.creator}
                  altTitles={item.altTitles}
                  altCreators={item.altCreators}
                  pixelWidth={34}
                  placeholderIcon="🎬"
                  placeholderBgClass="bg-[#18070c]"
                />
                <BookCoverMask isRevealed={false} />
              </div>
            )}

            {/* ART */}
            {item.category === 'art' && (
              <div 
                className="w-full aspect-[4/3] rounded p-2 bg-[#231b10] border-4 border-[#664e1c] shadow-2xl cursor-pointer"
                onClick={() => setIsZoomOpen(true)}
              >
                <img
                  src={item.image}
                  alt="Art Painting"
                  decoding="async"
                  className="w-full h-full object-contain rounded shadow"
                />
              </div>
            )}

          </div>

          {/* Picture Subtitle (Art only) */}
          {item.category === 'art' && (
            <button
              onClick={() => setIsZoomOpen(true)}
              className="mt-1.5 py-1 px-2 text-[9px] font-pixel-ui text-amber-300/85 hover:text-white flex items-center gap-1 cursor-pointer"
            >
              <ZoomIn className="w-3 h-3" />
              <span>Tap or click to zoom</span>
            </button>
          )}
        </div>

        {/* ================= GUESS CONTROLS ================= */}
        <div className="md:col-span-7 flex flex-col gap-3 sm:gap-3.5 min-w-0">

          {/* 1. YEAR GUESS */}
          <div className="pixel-wood-frame rounded p-3 sm:p-3.5 shadow">
            <div className="flex justify-between items-center mb-1.5 font-pixel-title text-[9px] text-[#ffe599]">
              <span>1. GUESS THE YEAR</span>
              <span className="text-amber-400 font-pixel-ui">{formatYearRange(minYear, maxYear)}</span>
            </div>

            {/* Easy mode 4 year buttons */}
            {hasYearChoices && easyOptions ? (
              <div className="grid grid-cols-4 gap-1.5 my-1">
                {easyOptions.years.map(yr => (
                  <button
                    key={yr}
                    onClick={() => {
                      sounds.playTick();
                      setSelectedYear(yr);
                    }}
                    className={`py-2.5 sm:py-2 px-1 rounded font-pixel-title text-[11px] sm:text-xs pixel-btn cursor-pointer ${
                      selectedYear === yr
                        ? 'bg-[#5c993d] border-2 border-[#97e072] text-white shadow font-bold'
                        : 'bg-[#29160d] border border-[#542813] text-[#ffe2a0] hover:bg-[#3d2012]'
                    }`}
                  >
                    {formatYear(yr)}
                  </button>
                ))}
              </div>
            ) : (
              /* Normal & Hard: Slider */
              <>
                <div className="flex items-center justify-center gap-1 sm:gap-2 py-1">
                  <button
                    type="button"
                    onClick={() => adjustYear(-coarseStep)}
                    aria-label={`Subtract ${coarseStep} years`}
                    title={`-${coarseStep} years`}
                    className="min-w-[36px] min-h-[40px] sm:min-h-[34px] p-1 px-2 bg-[#29160d] hover:bg-[#3d2012] border border-[#542813] text-amber-300 rounded pixel-btn cursor-pointer flex items-center justify-center shrink-0"
                  >
                    <ChevronsLeft className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => adjustYear(-1)}
                    aria-label="Subtract 1 year"
                    className="min-w-[36px] min-h-[40px] sm:min-h-[34px] p-1 px-2 sm:px-2.5 bg-[#29160d] hover:bg-[#3d2012] border border-[#542813] text-amber-300 font-pixel-title text-xs rounded pixel-btn cursor-pointer flex items-center justify-center shrink-0"
                  >
                    -1
                  </button>

                  <div className="px-1.5 sm:px-2 py-1 bg-[#170a04] border-2 border-[#e8a34d] focus-within:border-[#fde047] rounded flex-1 min-w-[96px] max-w-[156px] sm:min-w-[132px] text-center shadow-inner">
                    <input
                      type="text"
                      inputMode={minYear < 0 ? 'text' : 'numeric'}
                      aria-label="Type release year"
                      title={
                        minYear < 0
                          ? `Type a year (e.g. 800 BCE, 180 CE, or 1984)`
                          : `Type a year (${formatYearRange(minYear, maxYear)})`
                      }
                      value={yearInputText}
                      onChange={handleYearInputChange}
                      onBlur={commitTypedYear}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          commitTypedYear();
                          e.currentTarget.blur();
                        }
                      }}
                      maxLength={minYear < 0 ? 10 : 4}
                      className="w-full bg-transparent text-center font-pixel-title text-base sm:text-lg text-[#fcd34d] focus:outline-none tabular-nums"
                    />
                    <div className="text-[8px] font-pixel-ui text-[#b88c60] -mt-0.5">
                      {minYear < 0 ? 'e.g. 800 BCE / 1950' : 'type or slide'}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => adjustYear(1)}
                    aria-label="Add 1 year"
                    className="min-w-[36px] min-h-[40px] sm:min-h-[34px] p-1 px-2 sm:px-2.5 bg-[#29160d] hover:bg-[#3d2012] border border-[#542813] text-amber-300 font-pixel-title text-xs rounded pixel-btn cursor-pointer flex items-center justify-center shrink-0"
                  >
                    +1
                  </button>
                  <button
                    type="button"
                    onClick={() => adjustYear(coarseStep)}
                    aria-label={`Add ${coarseStep} years`}
                    title={`+${coarseStep} years`}
                    className="min-w-[36px] min-h-[40px] sm:min-h-[34px] p-1 px-2 bg-[#29160d] hover:bg-[#3d2012] border border-[#542813] text-amber-300 rounded pixel-btn cursor-pointer flex items-center justify-center shrink-0"
                  >
                    <ChevronsRight className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                  </button>
                </div>

                <div className="pt-2 pb-1">
                  <input
                    type="range"
                    min={isBookCategory ? 0 : minYear}
                    max={isBookCategory ? BOOK_SLIDER_MAX : maxYear}
                    value={isBookCategory ? bookYearToSliderPos(selectedYear) : selectedYear}
                    onChange={handleSliderChange}
                    aria-label="Select release year with slider"
                    className="w-full pixel-slider cursor-pointer block"
                  />
                  {isBookCategory && (
                    <div className="relative h-3.5 mt-1 text-[8px] font-pixel-ui text-[#c79a6b]/85 select-none">
                      {BOOK_SLIDER_TICKS.map((tick, idx) => (
                        <span
                          key={tick.label}
                          style={{ left: `${(tick.pos / BOOK_SLIDER_MAX) * 100}%` }}
                          className={`absolute top-0 whitespace-nowrap ${
                            idx === 0
                              ? 'translate-x-0'
                              : idx === BOOK_SLIDER_TICKS.length - 1
                              ? '-translate-x-full'
                              : '-translate-x-1/2'
                          }`}
                        >
                          {tick.label}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          {/* 2. TITLE / ARTIST GUESS */}
          <div className="pixel-wood-frame rounded p-3 sm:p-3.5 shadow">
            <div className="font-pixel-title text-[9px] text-[#ffe599] mb-1.5">
              2. GUESS {theme.creatorLabel.toUpperCase()} / TITLE
            </div>

            {/* Easy & Normal modes: 4 title cards */}
            {hasTitleChoices && easyOptions ? (
              <>
                <div className="grid grid-cols-1 min-[440px]:grid-cols-2 gap-2 my-1">
                  {easyOptions.identifications.map((opt, i) => (
                    <div
                      key={`${opt.title}-${opt.creator}-${i}`}
                      className="relative group hover:z-40 focus-within:z-40"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          sounds.playTick();
                          setSelectedEasyId(opt.label);
                        }}
                        aria-label={`${opt.title} by ${opt.creator}`}
                        className={`w-full h-full px-2.5 py-2.5 sm:p-2 rounded text-left pixel-btn cursor-pointer flex flex-col justify-between gap-0.5 ${
                          selectedEasyId === opt.label
                            ? 'bg-[#5c993d] border-2 border-[#97e072] text-white shadow'
                            : 'bg-[#29160d] border border-[#542813] text-[#ffe2a0] hover:bg-[#3d2012]'
                        }`}
                      >
                        <div className="font-pixel-title text-[10px] leading-snug line-clamp-2 break-words">
                          {opt.title}
                        </div>
                        <div className="text-[9px] sm:text-[8px] font-pixel-ui opacity-75 truncate">
                          by {opt.creator}
                        </div>
                      </button>

                      {/* Instant hover popover on pointer devices showing complete untruncated title & creator */}
                      <div
                        role="tooltip"
                        className={`hover-tooltip absolute bottom-full mb-2 z-50 w-max min-w-full max-w-[calc(100vw-2.5rem)] sm:max-w-xs px-2.5 py-2 rounded bg-[#140903] border-2 border-[#fcd34d] shadow-2xl pointer-events-none ${
                          i % 2 === 1 ? 'right-0' : 'left-0'
                        }`}
                      >
                        <div className="font-pixel-title text-[10px] leading-relaxed text-[#ffe599] whitespace-normal break-words">
                          {opt.title}
                        </div>
                        <div className="text-[9px] font-pixel-ui text-[#d7974e] mt-1 whitespace-normal break-words">
                          by {opt.creator}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Selected Choice Full-Title Preview (ensures full title & creator visibility on touchscreens too) */}
                {selectedEasyOption && (
                  <div className="mt-2 px-2.5 py-2 rounded bg-[#140903] border border-[#5c993d] text-left animate-fadeIn">
                    <div className="text-[8px] font-pixel-ui uppercase text-emerald-400 mb-0.5">
                      Selected Pick
                    </div>
                    <div className="font-pixel-title text-[10px] sm:text-xs leading-relaxed text-[#ffe599] break-words">
                      {selectedEasyOption.title}
                    </div>
                    <div className="text-[9px] sm:text-[10px] font-pixel-ui text-[#d7974e] mt-0.5 break-words">
                      by {selectedEasyOption.creator}
                    </div>
                  </div>
                )}
              </>
            ) : (
              /* Hard mode: Pure memory text input (no choices, no hints, no autocomplete) */
              <div className="relative">
                <input
                  type="text"
                  value={typedGuess}
                  autoComplete="off"
                  onChange={e => setTypedGuess(e.target.value)}
                  placeholder={`Type from memory: Title, ${theme.creatorLabel}, or both...`}
                  className="w-full px-3 py-2.5 sm:py-2 pr-9 rounded bg-[#170a04] border-2 border-[#542813] text-amber-100 placeholder-[#8c603a] font-pixel-body text-base sm:text-xs focus:outline-none focus:border-amber-400"
                />

                {typedGuess && (
                  <button
                    type="button"
                    aria-label="Clear guess text"
                    onClick={() => setTypedGuess('')}
                    className="absolute inset-y-0 right-0 px-3 flex items-center text-amber-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 3. SUBMIT BUTTON */}
          <button
            onClick={handleSubmit}
            disabled={isSubmitting}
            className="w-full py-3.5 sm:py-3 bg-[#be2e2e] hover:bg-[#d63a3a] border-4 border-[#570f0f] font-pixel-title text-xs min-[380px]:text-sm text-white rounded pixel-btn shadow-xl cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
          >
            <Check className="w-4 h-4" />
            <span>SUBMIT GUESS ({formatYear(displaySubmitYear)})</span>
          </button>

        </div>

      </div>

      {/* Lightbox Modal (Art only) */}
      {item.category === 'art' && (
        <ImageZoomModal
          isOpen={isZoomOpen}
          onClose={() => setIsZoomOpen(false)}
          imageUrl={item.highResImage || item.image}
          altText={item.title}
          category={item.category}
        />
      )}

      {/* Retro 30s Ad Modal */}
      {isAdModalOpen && (
        <RetroAdModal
          isOpen={isAdModalOpen}
          onClose={() => setIsAdModalOpen(false)}
          onAdCompleted={handleAdCompleted}
        />
      )}

    </div>
  );
};
