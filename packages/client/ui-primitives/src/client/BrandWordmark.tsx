import type { IconProps } from './icons/props.ts'
import { FISH_LOGO_PATH } from './FishLogo.tsx'

/** Display options for the official brand wordmark. */
export interface BrandWordmarkProps extends IconProps {
  /** Whether to include the leading brand mark; defaults to true. */
  includeMark?: boolean | undefined
}

/**
 * Render the full brand wordmark.
 * @param props.size - height in px (default 24; width follows the selected artwork).
 * @param props.className - extra class for layout placement.
 * @param props.includeMark - whether to include the leading brand mark.
 * @returns the wordmark svg (aria-hidden decorative brand art).
 */
export function BrandWordmark({ size = 24, className, includeMark = true }: BrandWordmarkProps) {
  const width = includeMark ? 182 : 156
  return (
    <svg
      width={(size * width) / 24}
      height={size}
      className={className}
      viewBox={includeMark ? '0 0 182 24' : '26 0 156 24'}
      fill="none"
      aria-hidden="true"
    >
      {includeMark ? <path d={FISH_LOGO_PATH} fill="currentColor" /> : null}
      <text
        x="30"
        y="17.6"
        textLength="76"
        lengthAdjust="spacingAndGlyphs"
        fontSize="17"
        fontWeight="600"
        fill="currentColor"
      >GigaChat</text>
      <rect x="126" y="5.5" width="56" height="14" rx="2" fill="currentColor" />
      <text
        x="131.5"
        y="15.9"
        textLength="45"
        lengthAdjust="spacingAndGlyphs"
        fontSize="8.4"
        fontWeight="700"
        fill="var(--dsw-alias-label-primary-inverted)"
      >HARNESS</text>
    </svg>
  )
}
