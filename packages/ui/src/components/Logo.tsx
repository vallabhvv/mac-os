import brandRoundLogo from '../assets/brand_round.png';

interface LogoProps {
  className?: string;
  width?: number | string;
  height?: number | string;
}

export function Logo({ className, width, height }: LogoProps) {
  return (
    <img
      src={brandRoundLogo}
      alt="Solapuri Streams"
      className={className}
      width={width}
      height={height}
      style={{ objectFit: 'contain', display: 'block' }}
      draggable={false}
    />
  );
}
