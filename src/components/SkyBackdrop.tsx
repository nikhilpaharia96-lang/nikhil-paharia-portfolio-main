import cloud from "../assets/images/cloud2.895414a23f99e60c66ea.webp";
import "./sky-backdrop.css";

/**
 * The shared "sky" background of the About, Projects and Videos sections: soft blue gradient with
 * slow drifting clouds. Drop it as the first child of a `relative overflow-hidden` section.
 */
export default function SkyBackdrop() {
  return (
    <div className="sky-bd" aria-hidden="true">
      <img src={cloud} alt="" loading="lazy" decoding="async" className="sky-bd__cloud sky-bd__cloud--1" />
      <img src={cloud} alt="" loading="lazy" decoding="async" className="sky-bd__cloud sky-bd__cloud--2" />
      <img src={cloud} alt="" loading="lazy" decoding="async" className="sky-bd__cloud sky-bd__cloud--3" />
    </div>
  );
}
