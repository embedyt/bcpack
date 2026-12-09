import React, { useEffect, useState } from 'react';
import { Delete, Eye, EyeOff, Phone, Video, X } from 'lucide-react';
import { CallType } from '../types/beamcall';
import { formatBeamId, isValidBeamId } from '../utils/beamId';
import {
  getServiceCodeHint,
  isUssdSequence,
  sanitizeDialpadInput,
} from '../utils/ussd';
import { playDialTone } from '../utils/toneGenerator';

interface DialpadPanelProps {
  dialInput: string;
  streamerMode: boolean;
  onDialInputChange: (next: string) => void;
  onStartCall: (beamId: string, callType: CallType) => void;
  onSubmitUssd: (code: string) => void;
  callError: string | null;
  onClearError: () => void;
  isBusy: boolean;
}

const KEYPAD_KEYS: Array<{ digit: string; sub: string }> = [
  { digit: '1', sub: '' },
  { digit: '2', sub: 'ABC' },
  { digit: '3', sub: 'DEF' },
  { digit: '4', sub: 'GHI' },
  { digit: '5', sub: 'JKL' },
  { digit: '6', sub: 'MNO' },
  { digit: '7', sub: 'PQRS' },
  { digit: '8', sub: 'TUV' },
  { digit: '9', sub: 'WXYZ' },
  { digit: '*', sub: '' },
  { digit: '0', sub: '+' },
  { digit: '#', sub: '' },
];

export const DialpadPanel: React.FC<DialpadPanelProps> = ({
  dialInput,
  streamerMode,
  onDialInputChange,
  onStartCall,
  onSubmitUssd,
  callError,
  onClearError,
  isBusy,
}) => {
  const [revealDigits, setRevealDigits] = useState(false);

  useEffect(() => {
    setRevealDigits(false);
  }, [streamerMode]);

  const sanitized = sanitizeDialpadInput(dialInput);
  const ussdMode = isUssdSequence(sanitized);
  const serviceHint = ussdMode ? getServiceCodeHint(sanitized) : null;
  const displayValue = ussdMode ? sanitized : formatBeamId(sanitized);
  const readyToCall = ussdMode ? sanitized.length >= 3 : isValidBeamId(sanitized);
  const isMasked = streamerMode && !revealDigits;

  const handleKeyPress = (key: string) => {
    onClearError();
    playDialTone(key);
    const next = sanitizeDialpadInput(sanitized + key);
    onDialInputChange(next);
  };

  const handleBackspace = () => {
    onClearError();
    if (sanitized.length > 0) {
      onDialInputChange(sanitized.slice(0, -1));
    }
  };

  const handleClear = () => {
    onClearError();
    onDialInputChange('');
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    onClearError();
    onDialInputChange(sanitizeDialpadInput(e.target.value));
  };

  const handleTriggerCall = (callType: CallType) => {
    if (ussdMode) {
      onSubmitUssd(sanitized);
      return;
    }
    onStartCall(sanitized, callType);
  };

  return (
    <div className="px-5 py-4 flex flex-col items-center justify-between h-full">
      <div className="w-full max-w-[340px]">
        <label htmlFor="beam-id-dial-input" className="sr-only">
          Enter 8-digit BeamID
        </label>
        <div className="relative flex items-center bg-[#F4F8FD] dark:bg-[#162033] border border-[#DCE7F5] dark:border-[#263449] focus-within:border-[#1A73E8] focus-within:bg-white dark:focus-within:bg-[#1B283E] rounded-full px-3 h-14 transition-colors">
          {streamerMode && (
            <button
              type="button"
              onClick={() => setRevealDigits((prev) => !prev)}
              aria-label={revealDigits ? 'Hide dialed digits' : 'Reveal dialed digits'}
              className="absolute left-2 min-h-[40px] min-w-[36px] rounded-full text-[#5F6368] dark:text-[#9AA5B4] hover:text-[#1A1D21] dark:hover:text-white hover:bg-[#E8F0FE] dark:hover:bg-[#23334C] flex items-center justify-center transition-colors cursor-pointer select-none"
            >
              {revealDigits ? (
                <EyeOff className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Eye className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          )}

          <input
            id="beam-id-dial-input"
            type={isMasked ? 'password' : 'text'}
            inputMode="tel"
            autoComplete="off"
            value={displayValue}
            onChange={handleTextChange}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && sanitized.length > 0) {
                e.preventDefault();
                handleTriggerCall('audio');
              }
            }}
            placeholder="Enter 8-digit BeamID"
            aria-label="8-digit BeamID input"
            className="w-full bg-transparent text-center font-mono-tabular text-xl font-semibold tracking-wider text-[#1A1D21] dark:text-[#F1F5F9] placeholder:text-[#80868B] dark:placeholder:text-[#6B7788] placeholder:text-sm placeholder:font-sans placeholder:tracking-normal focus:outline-none px-[74px]"
          />

          <div className="absolute right-2 flex items-center gap-0.5">
            {sanitized.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleBackspace}
                  aria-label="Backspace character"
                  className="min-h-[40px] min-w-[36px] rounded-full text-[#5F6368] dark:text-[#9AA5B4] hover:text-[#1A1D21] dark:hover:text-white hover:bg-[#E8F0FE] dark:hover:bg-[#23334C] flex items-center justify-center transition-colors cursor-pointer select-none"
                >
                  <Delete className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={handleClear}
                  aria-label="Clear BeamID input"
                  className="min-h-[40px] min-w-[36px] rounded-full text-[#5F6368] dark:text-[#9AA5B4] hover:text-[#1A1D21] dark:hover:text-white hover:bg-[#E8F0FE] dark:hover:bg-[#23334C] flex items-center justify-center transition-colors cursor-pointer select-none"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </>
            )}
          </div>
        </div>

        <div className="min-h-[24px] mt-1.5 flex items-center justify-center text-xs">
          {callError ? (
            <span
              role="alert"
              className="text-[#C5221F] dark:text-[#F28B82] font-medium text-center"
            >
              {callError}
            </span>
          ) : ussdMode ? (
            <span className="text-[#1967D2] dark:text-[#8AB4F8] font-medium text-center">
              {serviceHint || 'Сервісний код готовий'}
            </span>
          ) : sanitized.length > 0 ? (
            <span className="text-[#5F6368] dark:text-[#9AA5B4] font-mono-tabular">
              {sanitized.length}/8 digits
            </span>
          ) : (
            <span className="text-[#80868B] dark:text-[#7D8898]">
              Dial an 8-digit BeamID to start a call
            </span>
          )}
        </div>
      </div>

      <div
        className="my-2 grid grid-cols-3 gap-x-5 gap-y-2.5 place-items-center w-full max-w-[280px]"
        role="group"
        aria-label="Numeric dialpad"
      >
        {KEYPAD_KEYS.map(({ digit, sub }) => (
          <button
            key={digit}
            type="button"
            onClick={() => handleKeyPress(digit)}
            aria-label={`Dial ${digit}`}
            className="w-[68px] h-[68px] rounded-full bg-[#F4F8FD] dark:bg-[#172234] hover:bg-[#E8F0FE] dark:hover:bg-[#213049] active:scale-95 active:bg-[#D2E3FC] dark:active:bg-[#2A3D5C] border border-[#E2EBF6] dark:border-[#263449] flex flex-col items-center justify-center transition-all duration-100 cursor-pointer select-none touch-manipulation focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1A73E8]"
          >
            <span className="font-display text-[22px] font-semibold text-[#1A1D21] dark:text-[#F1F5F9] leading-none">
              {digit}
            </span>
            {sub ? (
              <span className="mt-1 text-[9px] font-semibold tracking-widest text-[#80868B] dark:text-[#8E9AA9] leading-none">
                {sub}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      <div className="pt-1 pb-2 flex items-center justify-center gap-7">
        <div className="flex flex-col items-center gap-1">
          <button
            type="button"
            disabled={isBusy && !ussdMode}
            onClick={() => handleTriggerCall('audio')}
            aria-label="Start voice call"
            className={`w-15 h-15 rounded-full flex items-center justify-center text-white shadow-md transition-all duration-150 cursor-pointer select-none touch-manipulation focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34A853] ${
              readyToCall
                ? 'bg-[#34A853] hover:bg-[#2E964A] active:scale-95 shadow-[#34A853]/30'
                : 'bg-[#34A853]/80 hover:bg-[#34A853]'
            }`}
          >
            <Phone className="w-6 h-6" aria-hidden="true" />
          </button>
          <span className="text-[11px] font-medium text-[#5F6368] dark:text-[#9AA5B4] select-none">
            Voice
          </span>
        </div>

        <div className="flex flex-col items-center gap-1">
          <button
            type="button"
            disabled={isBusy && !ussdMode}
            onClick={() => handleTriggerCall('video')}
            aria-label="Start video call"
            className={`w-16 h-16 rounded-full flex items-center justify-center text-white shadow-lg transition-all duration-150 cursor-pointer select-none touch-manipulation focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1A73E8] ${
              readyToCall
                ? 'bg-[#1A73E8] hover:bg-[#1765CC] active:scale-95 shadow-[#1A73E8]/30'
                : 'bg-[#1A73E8]/85 hover:bg-[#1A73E8]'
            }`}
          >
            <Video className="w-7 h-7" aria-hidden="true" />
          </button>
          <span className="text-[11px] font-medium text-[#1A73E8] dark:text-[#8AB4F8] select-none">
            Video
          </span>
        </div>
      </div>
    </div>
  );
};
