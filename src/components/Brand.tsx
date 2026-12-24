import { Link } from "react-router-dom";
import storeMark from "../assets/softish-mark.png";

type BrandProps = {
  className?: string;
  to?: string;
  label?: string;
};

export function Brand({ className = "", to = "/", label = "Softish Store home" }: BrandProps) {
  return (
    <Link className={`brand ${className}`.trim()} to={to} aria-label={label}>
      <img className="brand-mark" src={storeMark} alt="" width="40" height="40" decoding="async" />
      <span className="brand-name">
        Softish<span className="brand-store">Store</span>
      </span>
    </Link>
  );
}
