interface KeyboardSearchInputProps {
  value: string;
  onValueChange: (value: string) => void;
  /** Called with the committed value (kept for API compatibility with callers). */
  onSubmit?: (value: string) => void;
  placeholder?: string;
  className?: string;
  /** Accessible label for the input. */
  label?: string;
  inputRef?: React.Ref<HTMLInputElement>;
  /** Extra props forwarded to the underlying <input> (e.g. onKeyDown). */
  [key: string]: any;
}

/** Plain search input used by the VOD sidebar. */
export function KeyboardSearchInput({
  value,
  onValueChange,
  onSubmit: _onSubmit,
  placeholder,
  className,
  label,
  inputRef,
  ...rest
}: KeyboardSearchInputProps) {
  return (
    <input
      {...rest}
      ref={inputRef}
      type="text"
      className={className}
      placeholder={placeholder}
      aria-label={label || placeholder}
      value={value}
      onChange={(e) => onValueChange(e.target.value)}
    />
  );
}
