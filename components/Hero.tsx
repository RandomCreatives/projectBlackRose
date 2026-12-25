import Link from "next/link";
import { homeStory, venue } from "@/content/site";
import { ChristmasOrnaments } from "@/components/ChristmasArt";
import type { Status } from "@/lib/hours";

export default function Hero({
  initial,
  initialRoom,
  christmas,
}: {
  initial: Status;
  initialRoom: string;
  christmas: boolean;
}) {
  return (
    <div className="hero" id="top">
      <div className="hero-wm" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="wm-wide" src="/img/watermark.jpg" alt="" width={1600} height={1600} fetchPriority="high" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="wm-tall" src="/img/profile.jpg" alt="" width={900} height={1349} fetchPriority="high" />
      </div>
      <div className="hero-veil" aria-hidden="true" />
      {christmas ? <ChristmasOrnaments /> : null}

      <div className="wrap">
        <p className="kicker rv">Djibouti Street · Addis Ababa · Open daily</p>
        <h1>
          <span className="line">
            <span>Old connections.</span>
          </span>{" "}
          <span className="line">
            <span>New <em>memories.</em></span>
          </span>
        </h1>
        <p className="hero-intro">{homeStory.welcome}</p>

        <div className="cta rv" style={{ transitionDelay: ".5s" }}>
          <Link className="btn solid" href="/visit">
            Reserve a table <span className="arw">→</span>
          </Link>
          <Link className="btn" href="/menu">
            Open the menu
          </Link>
        </div>

        <div className="tonight rv" style={{ transitionDelay: ".72s" }}>
          <div className="inner">
            <div>
              <div className="k">Find us</div>
              <div className="v">
                {venue.address.line1}
                <br />
                <small style={{ whiteSpace: "nowrap" }}>{venue.address.line2}</small>
              </div>
            </div>
            <div>
              <div className="k">{initial.headline}</div>
              <div className="v">
                <span className="dot" aria-hidden="true" />
                <span>{initial.window}</span>
              </div>
            </div>
            <div>
              <div className="k">Tonight’s room</div>
              <div className="v">{initialRoom}</div>
            </div>
            <div>
              <div className="k">Guests say</div>
              <div className="v">
                <span className="stars" aria-hidden="true">
                  ★★★★★
                </span>{" "}
                {venue.ratings.google.score} · {venue.ratings.google.count}
                <span className="sr-only">
                  {venue.ratings.google.score} out of 5, {venue.ratings.google.count} Google reviews
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="cue" aria-hidden="true">
        <span>Scroll</span>
        <i />
      </div>
    </div>
  );
}
