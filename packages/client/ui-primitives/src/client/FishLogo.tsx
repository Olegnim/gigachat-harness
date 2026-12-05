import type { IconProps } from './icons/props.ts'

/** Native viewBox of {@link FISH_LOGO_PATH} (width and height in user units). */
export const FISH_LOGO_VIEWBOX = { width: 24, height: 24 }

/**
 * The brand mark path data: a ring open at the upper right with a crossbar, in the 24-unit box of {@link FISH_LOGO_VIEWBOX}.
 * Exported for consumers that compose their own svg (entrance effects, masks) around the same geometry.
 */
export const FISH_LOGO_PATH = 'M21.6 12A9.6 9.6 0 1 1 16.507 3.524L14.704 6.906A5.76 5.76 0 1 0 17.76 12ZM12 10.08H21.6V13.92H12Z'

/**
 * Render the brand mark.
 * @param props.size - width in px (default 24; the mark is square).
 * @param props.className - extra class for layout placement.
 * @returns the mark svg (aria-hidden; pair with the wordmark for accessibility).
 */
export function FishLogo({ size = 24, className }: IconProps) {
  return (
    <svg
      width={size}
      height={(size * FISH_LOGO_VIEWBOX.height) / FISH_LOGO_VIEWBOX.width}
      className={className}
      viewBox={`0 0 ${FISH_LOGO_VIEWBOX.width} ${FISH_LOGO_VIEWBOX.height}`}
      fill="none"
      aria-hidden="true"
    >
      <path d={FISH_LOGO_PATH} fill="currentColor" />
    </svg>
  )
}
