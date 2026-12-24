import gumroadIcon from "../assets/gumroad-icon.png";
import gumroadWordmark from "../assets/gumroad-logo.svg";

/** Official Gumroad assets from assets.gumroad.com, scaled without alteration. */
export function GumroadAttribution({ compact = false }: { compact?: boolean }) {
  return (
    <span
      className={`gumroad-attribution${compact ? " gumroad-attribution--compact" : ""}`}
      role="img"
      aria-label="Powered by Gumroad"
    >
      <span className="gumroad-attribution__label" aria-hidden="true">Powered by</span>
      <span className="gumroad-attribution__lockup" aria-hidden="true">
        <img className="gumroad-attribution__icon" src={gumroadIcon} alt="" width="32" height="32" />
        <img className="gumroad-attribution__wordmark" src={gumroadWordmark} alt="" width="157" height="22" />
      </span>
    </span>
  );
}
