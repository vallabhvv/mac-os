import { useState } from 'react';
import { OnScreenKeyboardModal } from './OnScreenKeyboardModal';

interface KeyboardSearchInputProps {
  value: string;
  onValueChange: (value: string) => void;
  /** Mimic Enter on the host search box, called with the committed value. */
  onSubmit?: (value: string) => void;
  placeholder?: string;
  className?: string;
  /** Short label for the phone remote prompt / OSK title. */
  label?: string;
  inputRef?: React.Ref<HTMLInputElement>;
  /** Extra props forwarded to the underlying <input> (e.g. onKeyDown). */
  [key: string]: any;
}

/**
 * Search input that is controller/remote friendly:
 *  - selecting it with a physical controller opens the on-screen keyboard,
 *  - selecting it with the phone remote pops a query box on the phone page,
 *  - mouse users keep normal typing.
 */
export function KeyboardSearchInput({
  value,
  onValueChange,
  onSubmit,
  placeholder,
  className,
  label,
  inputRef,
  ...rest
}: KeyboardSearchInputProps) {
  const [showKeyboard, setShowKeyboard] = useState(false);

  const handleActivate = (e: React.MouseEvent<HTMLInputElement>) => {
    // Controller/remote "select" on the input opens a typing surface instead of
    // the native desktop input. Mouse clicks (tv-nav mode is cleared on
    // mousedown) keep normal typing.
    if (!document.body.classList.contains('tv-nav-active')) return;
    e.preventDefault();
    setShowKeyboard(true);
  };

  return (
    <>
      <input
        {...rest}
        ref={inputRef}
        type="text"
        className={className}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        onClick={handleActivate}
      />
      {showKeyboard && (
        <OnScreenKeyboardModal
          initialValue={value}
          title={label || placeholder || 'Enter search'}
          onValueChange={onValueChange}
          onCommit={(v) => {
            setShowKeyboard(false);
            onValueChange(v);
            onSubmit?.(v);
          }}
          onCancel={() => setShowKeyboard(false)}
        />
      )}
    </>
  );
}
