import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

type Screen =
  | "landing"
  | "signin"
  | "home"
  | "browse"
  | "detail"
  | "report"
  | "activity"
  | "admin"
  | "dropoffs"
  | "register"
  | "claims"
  | "handovers"
  | "audit";
type Go = (screen: Screen) => void;

const photo = {
  hero: "https://images.unsplash.com/photo-1648818332816-fb1acfd7a2e1?auto=format&fit=crop&w=1200&q=85",
  wallet:
    "https://images.unsplash.com/photo-1606299420888-df7dd2bf841f?auto=format&fit=crop&w=700&q=85",
  headphones:
    "https://images.unsplash.com/photo-1608377205627-b3b6fd76f18c?auto=format&fit=crop&w=700&q=85",
  phone:
    "https://images.unsplash.com/photo-1700403272376-484dd3360880?auto=format&fit=crop&w=700&q=85",
  charger:
    "https://images.unsplash.com/photo-1591623756012-d7cb66813afb?auto=format&fit=crop&w=700&q=85",
};
const items = [
  {
    name: "Brown leather wallet",
    type: "Accessories",
    place: "SEECS · Library foyer",
    time: "Today, 10:42",
    status: "At the desk",
    image: photo.wallet,
  },
  {
    name: "Black over-ear headphones",
    type: "Electronics",
    place: "SEECS · Lab 2",
    time: "Yesterday",
    status: "At the desk",
    image: photo.headphones,
  },
  {
    name: "Graphite mobile phone",
    type: "Electronics",
    place: "NBS · Cafeteria",
    time: "12 Nov",
    status: "Left in place",
    image: photo.phone,
  },
  {
    name: "White USB-C charger",
    type: "Electronics",
    place: "SADA · Studio 4",
    time: "11 Nov",
    status: "At the desk",
    image: photo.charger,
  },
];
const paths: Record<string, React.ReactNode> = {
  home: (
    <>
      <path d="m3 11 9-8 9 8" />
      <path d="M5.5 9.5V21h13V9.5M9.5 21v-7h5v7" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4 4" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  activity: (
    <>
      <path d="M4 5h16v15H4zM8 3v4m8-4v4M7 11h10M7 15h6" />
    </>
  ),
  arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
  back: <path d="M19 12H5m5-5-5 5 5 5" />,
  pin: (
    <>
      <path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3 20 6v5c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z" />
      <path d="m8.5 12 2.2 2.2 4.8-5" />
    </>
  ),
  box: (
    <>
      <path d="m4 7 8-4 8 4v10l-8 4-8-4zM4 7l8 4 8-4m-8 4v10" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c.8-5 3.4-7 8-7s7.2 2 8 7" />
    </>
  ),
  check: <path d="m5 12 4 4L19 6" />,
  filter: <path d="M4 6h16M7 12h10M10 18h4" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
};
function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {paths[name]}
    </svg>
  );
}
function Logo({ inverse = false }: { inverse?: boolean }) {
  return (
    <div className={`logo ${inverse ? "inverse" : ""}`}>
      <span className="logoMark">
        F<i>&</i>
      </span>
      <span>
        <b>Foundry</b>
        <small>NUST campus service</small>
      </span>
    </div>
  );
}
const Button = ({
  children,
  kind = "dark",
  onClick,
}: {
  children: React.ReactNode;
  kind?: string;
  onClick?: () => void;
}) => (
  <button className={`btn ${kind}`} onClick={onClick}>
    {children}
  </button>
);

function Landing({ go }: { go: Go }) {
  return (
    <div>
      <header className="publicNav">
        <Logo />
        <nav>
          <button onClick={() => go("browse")}>Browse items</button>
          <a href="#how">How it works</a>
          <Button onClick={() => go("signin")}>Sign in</Button>
        </nav>
      </header>
      <main>
        <section className="hero">
          <div className="heroCopy">
            <div className="eyebrow">
              <i /> A campus service made for everyone
            </div>
            <h1>
              Lost something?
              <br />
              <em>Let’s bring it home.</em>
            </h1>
            <p>
              Search verified finds from across campus, or tell the community what’s missing.
              Private details stay private.
            </p>
            <div className="actions">
              <Button kind="yellow" onClick={() => go("browse")}>
                Browse found items <Icon name="arrow" size={18} />
              </Button>
              <button className="link" onClick={() => go("report")}>
                Report a lost item <Icon name="arrow" size={17} />
              </button>
            </div>
            <div className="trust">
              <span>
                <i>B</i>
                <i>S</i>
                <i>A</i>
              </span>
              <p>
                <b>43 items returned</b>
                <br />
                by our community this month
              </p>
            </div>
          </div>
          <div className="heroArt">
            <img src={photo.hero} alt="Everyday items arranged on a desk" />
            <div className="foundToast">
              <i>
                <Icon name="check" size={17} />
              </i>
              <span>
                <small>JUST REUNITED</small>
                <b>Keys found at C1</b>
                <em>Returned in under 2 hours</em>
              </span>
            </div>
            <strong>found!</strong>
          </div>
        </section>
        <div className="ticker">
          <b>Latest campus finds</b>
          <span>Calculator at SEECS · Water bottle at SADA · Keys at C1 · Earbuds at NBS</span>
        </div>
        <section className="how" id="how">
          <div>
            <div className="eyebrow">A safer return</div>
            <h2>
              Simple from lost
              <br />
              to found.
            </h2>
          </div>
          <ol>
            <li>
              <span>01</span>
              <div>
                <h3>Tell us what happened</h3>
                <p>Report a missing or found item with the details you remember.</p>
              </div>
            </li>
            <li>
              <span>02</span>
              <div>
                <h3>Find a possible match</h3>
                <p>Browse verified items without exposing private proof details.</p>
              </div>
            </li>
            <li>
              <span>03</span>
              <div>
                <h3>Verify, then reunite</h3>
                <p>Desk staff confirm ownership and record a secure handover.</p>
              </div>
            </li>
          </ol>
        </section>
      </main>
      <footer>
        <Logo inverse />
        <p>Helping good things find their way back.</p>
        <small>NUST Campus Services · 2026</small>
      </footer>
    </div>
  );
}

function SignIn({ go }: { go: Go }) {
  const [role, setRole] = useState("student");
  return (
    <div className="auth">
      <button className="back" onClick={() => go("landing")}>
        <Icon name="back" size={17} /> Back to Foundry
      </button>
      <div className="authCard">
        <aside>
          <Logo inverse />
          <div>
            <strong>“</strong>
            <blockquote>
              I found my calculator the morning before my exam. The desk updates made it feel safe
              the whole way.
            </blockquote>
            <p>— Areeba, SEECS ’27</p>
          </div>
          <small>Official NUST campus service</small>
        </aside>
        <section>
          <div className="eyebrow">Welcome back</div>
          <h1>Sign in to Foundry</h1>
          <p>Use your university credentials to continue.</p>
          <div className="switch">
            <button
              className={role === "student" ? "active" : ""}
              onClick={() => setRole("student")}
            >
              Student
            </button>
            <button className={role === "admin" ? "active" : ""} onClick={() => setRole("admin")}>
              Desk administrator
            </button>
          </div>
          <label>
            University email
            <input
              key={role}
              defaultValue={role === "student" ? "bilal@seecs.edu.pk" : "desk.admin@seecs.edu.pk"}
            />
          </label>
          <label>
            Password
            <input type="password" defaultValue="password123" />
          </label>
          <div className="between">
            <label>
              <input type="checkbox" defaultChecked /> Keep me signed in
            </label>
            <button>Forgot password?</button>
          </div>
          <Button onClick={() => go(role === "student" ? "home" : "admin")}>
            Continue <Icon name="arrow" size={18} />
          </Button>
          <div className="secure">
            <Icon name="shield" size={17} /> Protected by NUST single sign-on.
          </div>
        </section>
      </div>
    </div>
  );
}

const studentNav: [Screen, string, string][] = [
  ["home", "home", "Home"],
  ["browse", "search", "Browse"],
  ["report", "plus", "Report"],
  ["activity", "activity", "Activity"],
];
const adminNav: [Screen, string, string][] = [
  ["admin", "home", "Overview"],
  ["dropoffs", "box", "Pending drop-offs"],
  ["register", "activity", "Item register"],
  ["claims", "shield", "Claims & disputes"],
  ["handovers", "user", "Handovers"],
  ["audit", "clock", "Audit history"],
];
function Shell({
  admin = false,
  screen,
  go,
  children,
}: {
  admin?: boolean;
  screen: Screen;
  go: Go;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false),
    nav = admin ? adminNav : studentNav;
  return (
    <div className={`shell ${admin ? "adminShell" : ""}`}>
      <aside className={open ? "open" : ""}>
        <div className="mobileSide">
          <Logo inverse />
          <button onClick={() => setOpen(false)}>
            <Icon name="close" />
          </button>
        </div>
        <Logo inverse />
        {admin && (
          <>
            <div className="workspaceLabel">WORKSPACE</div>
            <div className="workspace">
              <i>SC</i>
              <span>
                <b>SEECS Central Desk</b>
                <small>NUST · H-12 Campus</small>
              </span>
            </div>
          </>
        )}
        <nav>
          {nav.map(([id, icon, label]) => (
            <button
              key={id}
              className={screen === id || (id === "browse" && screen === "detail") ? "active" : ""}
              onClick={() => {
                go(id);
                setOpen(false);
              }}
            >
              <Icon name={icon} />
              <span>{label}</span>
              {((id === "activity" && !admin) || id === "dropoffs") && <i>{admin ? "8" : "2"}</i>}
            </button>
          ))}
        </nav>
        {!admin && (
          <div className="sideHelp">
            <b>Found something?</b>
            <p>Small actions make a kinder campus.</p>
            <button onClick={() => go("report")}>
              Create a report <Icon name="arrow" size={15} />
            </button>
          </div>
        )}
        <div className="profile">
          <i>{admin ? "AK" : "BK"}</i>
          <span>
            <b>{admin ? "Ayesha Khan" : "Bilal Khan"}</b>
            <small>{admin ? "Desk administrator" : "SEECS · Student"}</small>
          </span>
        </div>
      </aside>
      <div className="shellMain">
        <header className="topbar">
          <button className="menu" onClick={() => setOpen(true)}>
            <Icon name="menu" />
          </button>
          <span>
            <i /> {admin ? "Desk open · closes 5:00 PM" : "Campus desks are open until 5:00 PM"}
          </span>
          {admin ? (
            <Button kind="yellow" onClick={() => go("register")}>
              <Icon name="plus" size={16} /> Register item
            </Button>
          ) : (
            <b>BK</b>
          )}
        </header>
        {children}
        {!admin && (
          <nav className="mobileNav">
            {studentNav.map(([id, icon, label]) => (
              <button className={screen === id ? "active" : ""} onClick={() => go(id)} key={id}>
                <Icon name={icon} />
                <small>{label}</small>
              </button>
            ))}
          </nav>
        )}
      </div>
    </div>
  );
}

function Home({ go }: { go: Go }) {
  return (
    <div className="page">
      <div className="pageTitle">
        <div>
          <div className="eyebrow">Thursday, 14 November</div>
          <h1>Good morning, Bilal.</h1>
          <p>Here’s what’s happening with your reports.</p>
        </div>
        <Button kind="yellow" onClick={() => go("report")}>
          <Icon name="plus" size={18} /> New report
        </Button>
      </div>
      <section className="stats">
        <div>
          <small>ACTIVE REPORTS</small>
          <b>2</b>
          <span>↑ 1 this week</span>
        </div>
        <div>
          <small>OPEN CLAIMS</small>
          <b>1</b>
          <span>Desk reviewing</span>
        </div>
        <div>
          <small>ITEMS RETURNED</small>
          <b>3</b>
          <span>Thanks for helping</span>
        </div>
        <div className="privacy">
          <Icon name="shield" />
          <p>
            <b>Your proof stays private.</b>
            <br />
            Only desk staff can view claim details.
          </p>
        </div>
      </section>
      <div className="homeGrid">
        <section>
          <div className="sectionTitle">
            <div>
              <div className="eyebrow">Search the campus</div>
              <h2>What are you looking for?</h2>
            </div>
          </div>
          <div className="bigSearch">
            <Icon name="search" />
            <input placeholder="Try “black wallet” or “calculator”" />
            <button onClick={() => go("browse")}>Search</button>
          </div>
          <div className="popular">
            Popular: <button>Wallet</button>
            <button>Keys</button>
            <button>Calculator</button>
          </div>
          <div className="sectionTitle recent">
            <div>
              <div className="eyebrow">Fresh finds</div>
              <h2>Recently verified</h2>
            </div>
            <button className="link" onClick={() => go("browse")}>
              View all <Icon name="arrow" size={16} />
            </button>
          </div>
          <div className="compactList">
            {items.slice(0, 3).map((i) => (
              <button key={i.name} onClick={() => go("detail")}>
                <img src={i.image} alt="" />
                <span>
                  <b>{i.name}</b>
                  <small>{i.place}</small>
                </span>
                <Icon name="arrow" size={17} />
              </button>
            ))}
          </div>
        </section>
        <aside className="updates">
          <div className="eyebrow">Your updates</div>
          <h2>Recent activity</h2>
          <div className="timeline">
            <div className="now">
              <i>
                <Icon name="shield" size={15} />
              </i>
              <span>
                <small>TODAY · 9:15 AM</small>
                <b>Your claim is being reviewed</b>
                <p>Brown leather wallet · SEECS</p>
                <button onClick={() => go("activity")}>View claim</button>
              </span>
            </div>
            <div>
              <i>
                <Icon name="check" size={15} />
              </i>
              <span>
                <small>12 NOV</small>
                <b>Found report published</b>
                <p>Blue water bottle · SADA</p>
              </span>
            </div>
            <div>
              <i>
                <Icon name="box" size={15} />
              </i>
              <span>
                <small>08 NOV</small>
                <b>Item returned</b>
                <p>Black notebook · NBS</p>
              </span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

function Browse({ go }: { go: Go }) {
  const [query, setQuery] = useState(""),
    [category, setCategory] = useState("All");
  const shown = items.filter(
    (i) =>
      (category === "All" || i.type === category) &&
      i.name.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <div className="page">
      <div className="pageTitle">
        <div>
          <div className="eyebrow">Verified campus finds</div>
          <h1>Browse found items</h1>
          <p>Public details only. Private proof is requested when you claim.</p>
        </div>
        <div className="count">
          <b>24</b> items currently listed
        </div>
      </div>
      <div className="toolbar">
        <div>
          <Icon name="search" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by item or keyword"
          />
        </div>
        <button>
          <Icon name="pin" size={17} /> All locations
        </button>
        <button>
          <Icon name="filter" size={17} /> Filters <i>2</i>
        </button>
      </div>
      <div className="tabs">
        {["All", "Electronics", "Accessories", "Books", "Clothing"].map((c) => (
          <button className={category === c ? "active" : ""} onClick={() => setCategory(c)} key={c}>
            {c}
          </button>
        ))}
      </div>
      <div className="resultHead">
        <span>Showing {shown.length} recent matches</span>
        <label>
          Sort by{" "}
          <select>
            <option>Most recent</option>
            <option>Nearest desk</option>
          </select>
        </label>
      </div>
      {shown.length ? (
        <div className="itemGrid">
          {shown.map((i) => (
            <article key={i.name} onClick={() => go("detail")}>
              <div className="itemPhoto">
                <img src={i.image} alt={i.name} />
                <span>{i.status}</span>
              </div>
              <div className="itemText">
                <small>{i.type}</small>
                <h3>{i.name}</h3>
                <p>
                  <Icon name="pin" size={14} />
                  {i.place}
                </p>
                <div>
                  <span>
                    <Icon name="clock" size={14} />
                    {i.time}
                  </span>
                  <button>
                    <Icon name="arrow" size={17} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty">
          <i>
            <Icon name="search" size={27} />
          </i>
          <h2>No items match that search</h2>
          <p>Try a broader word, or report the item so campus desks know to look out for it.</p>
          <Button onClick={() => go("report")}>Report a lost item</Button>
        </div>
      )}
    </div>
  );
}

function Detail({ go }: { go: Go }) {
  const [done, setDone] = useState(false);
  return (
    <div className="page">
      <button className="back" onClick={() => go("browse")}>
        <Icon name="back" size={17} /> Back to all items
      </button>
      <div className="detail">
        <div className="detailPhoto">
          <img src={photo.wallet} alt="Brown leather wallet" />
          <span>1 / 2</span>
        </div>
        <section>
          <div className="detailMeta">
            <span>
              <Icon name="check" size={14} /> Verified at desk
            </span>
            <small>ITEM #SF-1043</small>
          </div>
          <h1>Brown leather wallet</h1>
          <p>Accessories · Found today at 10:42 AM</p>
          <div className="location">
            <Icon name="pin" />
            <span>
              <small>FOUND AT</small>
              <b>SEECS Library foyer</b>
              <em>Currently held at SEECS Central Desk</em>
            </span>
          </div>
          <p className="description">
            A small brown leather wallet with a zip compartment. Sensitive identifying details have
            been hidden to protect the owner.
          </p>
          <div className="notice">
            <Icon name="shield" />
            <p>
              <b>Know something only the owner would know?</b>
              <br />
              Your proof is shared privately with authorised desk staff.
            </p>
          </div>
          {!done ? (
            <div className="claim">
              <label>
                Private proof of ownership
                <textarea placeholder="Describe a detail not visible here — for example, a card, mark, or what’s inside." />
              </label>
              <Button kind="yellow" onClick={() => setDone(true)}>
                Submit claim for review <Icon name="arrow" size={17} />
              </Button>
              <small>Bring your student ID to collection.</small>
            </div>
          ) : (
            <div className="success">
              <i>
                <Icon name="check" />
              </i>
              <span>
                <h3>Claim submitted</h3>
                <p>SEECS desk staff will review your private proof.</p>
                <button onClick={() => go("activity")}>
                  Track this claim <Icon name="arrow" size={15} />
                </button>
              </span>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function Report({ go }: { go: Go }) {
  const [step, setStep] = useState(1),
    [type, setType] = useState("lost"),
    [done, setDone] = useState(false);
  if (done)
    return (
      <div className="page">
        <div className="reportDone">
          <i>
            <Icon name="check" size={30} />
          </i>
          <div className="eyebrow">Report received</div>
          <h1>The campus is now looking out for it.</h1>
          <p>
            Your report <b>#LF-2088</b> is active. We’ll notify you when a possible match is
            verified.
          </p>
          <div>
            <Button kind="yellow" onClick={() => go("activity")}>
              Track report
            </Button>
            <button className="link" onClick={() => go("home")}>
              Back home
            </button>
          </div>
        </div>
      </div>
    );
  const labels = ["Report type", "Item details", "When & where", "Review"];
  return (
    <div className="page">
      <div className="pageTitle">
        <div>
          <div className="eyebrow">Create a report</div>
          <h1>{type === "lost" ? "Tell us what went missing." : "Help an item find its owner."}</h1>
          <p>Share useful details, but keep private proof out of the public description.</p>
        </div>
        <button className="back" onClick={() => go("home")}>
          <Icon name="close" size={17} /> Save & exit
        </button>
      </div>
      <div className="reportLayout">
        <aside className="stepper">
          {labels.map((l, i) => (
            <button
              key={l}
              className={step === i + 1 ? "active" : step > i + 1 ? "done" : ""}
              onClick={() => step > i + 1 && setStep(i + 1)}
            >
              <i>{step > i + 1 ? <Icon name="check" size={14} /> : i + 1}</i>
              <span>
                <b>{l}</b>
                <small>
                  {["Lost or found", "Describe the item", "Add context", "Check and submit"][i]}
                </small>
              </span>
            </button>
          ))}
          <div>
            <Icon name="shield" />
            <p>
              <b>Privacy tip</b>
              <br />
              Don’t publish serial numbers or unique proof.
            </p>
          </div>
        </aside>
        <section className="form">
          <small>STEP {step} OF 4</small>
          {step === 1 && (
            <>
              <h2>What happened?</h2>
              <p>Choose the option that best describes your report.</p>
              <div className="choice">
                <button
                  className={type === "lost" ? "selected" : ""}
                  onClick={() => setType("lost")}
                >
                  <i>
                    <Icon name="search" />
                  </i>
                  <span>
                    <b>I lost something</b>
                    <small>Ask campus desks and students to look out for it.</small>
                  </span>
                  <em />
                </button>
                <button
                  className={type === "found" ? "selected" : ""}
                  onClick={() => setType("found")}
                >
                  <i>
                    <Icon name="box" />
                  </i>
                  <span>
                    <b>I found something</b>
                    <small>Tell us where it is or arrange a desk drop-off.</small>
                  </span>
                  <em />
                </button>
              </div>
            </>
          )}
          {step === 2 && (
            <>
              <h2>Describe the item</h2>
              <p>A clear, public description makes matching easier.</p>
              <div className="fieldRow">
                <label>
                  Category
                  <select>
                    <option>Accessories</option>
                    <option>Electronics</option>
                  </select>
                </label>
                <label>
                  Colour
                  <select>
                    <option>Brown</option>
                    <option>Black</option>
                  </select>
                </label>
              </div>
              <label>
                Item name
                <input defaultValue="Leather wallet" />
              </label>
              <label>
                Public description
                <textarea defaultValue="Small leather wallet, likely misplaced near the library entrance." />
              </label>
              <label className="upload">
                <Icon name="plus" />
                <span>
                  <b>Add a photo</b>
                  <small>PNG or JPG · up to 8 MB</small>
                </span>
              </label>
            </>
          )}
          {step === 3 && (
            <>
              <h2>When and where?</h2>
              <p>An approximate time and location are completely fine.</p>
              <div className="fieldRow">
                <label>
                  Campus school
                  <select>
                    <option>SEECS</option>
                    <option>NBS</option>
                    <option>SADA</option>
                  </select>
                </label>
                <label>
                  Date
                  <input type="date" defaultValue="2026-11-14" />
                </label>
              </div>
              <label>
                Last seen location
                <input defaultValue="SEECS Library foyer" />
              </label>
              <label>
                Additional context
                <textarea placeholder="Which floor, room, or nearby landmark?" />
              </label>
            </>
          )}
          {step === 4 && (
            <>
              <h2>Review your report</h2>
              <p>Check the public information before sending it to the campus community.</p>
              <div className="review">
                <span>
                  REPORT TYPE<b>{type === "lost" ? "Lost item" : "Found item"}</b>
                </span>
                <button onClick={() => setStep(1)}>Edit</button>
                <span>
                  ITEM<b>Brown leather wallet · Accessories</b>
                </span>
                <button onClick={() => setStep(2)}>Edit</button>
                <span>
                  WHEN & WHERE<b>14 Nov 2026 · SEECS Library foyer</b>
                </span>
                <button onClick={() => setStep(3)}>Edit</button>
              </div>
              <label className="consent">
                <input type="checkbox" defaultChecked /> I confirm this report is accurate and
                contains no private information.
              </label>
            </>
          )}
          <div className="formActions">
            {step > 1 && (
              <Button kind="secondary" onClick={() => setStep(step - 1)}>
                <Icon name="back" size={16} /> Back
              </Button>
            )}
            <Button onClick={() => (step < 4 ? setStep(step + 1) : setDone(true))}>
              {step === 4 ? "Submit report" : "Continue"} <Icon name="arrow" size={16} />
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}

function Activity({ go }: { go: Go }) {
  const rows = [
    [
      "CLAIM",
      photo.wallet,
      "Under review",
      "Brown leather wallet",
      "Your ownership proof is being reviewed by the SEECS Central Desk.",
    ],
    [
      "LOST",
      "",
      "Looking for matches",
      "Casio scientific calculator",
      "Your lost report is active across campus desks.",
    ],
    [
      "FOUND",
      photo.charger,
      "Returned",
      "White USB-C charger",
      "This item was collected by its owner. Thanks for helping.",
    ],
  ];
  return (
    <div className="page">
      <div className="pageTitle">
        <div>
          <div className="eyebrow">Your account</div>
          <h1>Reports & claims</h1>
          <p>Follow each item from report to return.</p>
        </div>
      </div>
      <div className="tabs activityTabs">
        <button className="active">
          All activity <i>3</i>
        </button>
        <button>
          My reports <i>2</i>
        </button>
        <button>
          My claims <i>1</i>
        </button>
      </div>
      <div className="activityList">
        {rows.map((r, i) => (
          <article key={r[3]}>
            <div className={`activityPhoto ${!r[1] ? "blank" : ""}`}>
              {r[1] ? <img src={r[1]} alt="" /> : <Icon name="search" />}
              <span>{r[0]}</span>
            </div>
            <div>
              <span className={`status s${i}`}>{r[2]}</span>
              <h3>{r[3]}</h3>
              <p>{r[4]}</p>
              <small>Updated {i ? "12 Nov 2026" : "today at 9:15 AM"}</small>
            </div>
            <button onClick={() => i === 0 && go("detail")}>
              View details <Icon name="arrow" size={16} />
            </button>
          </article>
        ))}
      </div>
    </div>
  );
}

const deskRows = [
  [
    "SF-1043",
    "Brown leather wallet",
    "Accessories",
    "Bilal Khan",
    "Today, 10:42",
    "Pending drop-off",
  ],
  [
    "SF-1044",
    "Scientific calculator",
    "Electronics",
    "Hira Ahmed",
    "Today, 09:18",
    "Pending drop-off",
  ],
  ["SF-1045", "Blue water bottle", "Personal", "Ali Raza", "Yesterday, 16:30", "At desk"],
  ["SF-1046", "Wireless earbuds", "Electronics", "Sara Noor", "12 Nov, 14:05", "Claim open"],
];
function AdminHome({ go }: { go: Go }) {
  return (
    <div className="adminPage">
      <div className="adminTitle">
        <div>
          <div className="eyebrow">Thursday, 14 November</div>
          <h1>Desk overview</h1>
          <p>SEECS Lost & Found · Daily operations</p>
        </div>
        <div>
          <small>ON SHIFT</small>
          <b>Ayesha Khan</b>
          <span>Since 8:30 AM</span>
        </div>
      </div>
      <section className="metrics">
        {[
          ["Pending drop-offs", "08", "Awaiting physical check"],
          ["Items in custody", "34", "Across 5 categories"],
          ["Open claims", "05", "1 requires attention"],
          ["Handed over today", "03", "All receipts recorded"],
        ].map((x) => (
          <div key={x[0]}>
            <small>{x[0]}</small>
            <b>{x[1]}</b>
            <span>{x[2]}</span>
          </div>
        ))}
      </section>
      <div className="adminGrid">
        <section className="ops">
          <div className="sectionTitle">
            <div>
              <div className="eyebrow">Needs attention</div>
              <h2>Pending drop-offs</h2>
              <p>Verify physical custody before enabling claims.</p>
            </div>
            <button className="link" onClick={() => go("dropoffs")}>
              View queue <Icon name="arrow" size={16} />
            </button>
          </div>
          <div className="deskList">
            {deskRows.slice(0, 3).map((r, i) => (
              <button key={r[0]} onClick={() => go("dropoffs")}>
                <i>{["WA", "CAL", "BT"][i]}</i>
                <span>
                  <b>{r[1]}</b>
                  <small>
                    {r[0]} · {r[2]}
                  </small>
                </span>
                <span>
                  <small>REPORTED BY</small>
                  {r[3]}
                </span>
                <span>
                  <small>RECEIVED</small>
                  {r[4]}
                </span>
                <em>{r[5]}</em>
                <Icon name="arrow" size={16} />
              </button>
            ))}
          </div>
        </section>
        <aside className="chart">
          <div className="eyebrow">Today at the desk</div>
          <h2>7 actions recorded</h2>
          <div className="bars">
            {[30, 55, 42, 76, 64, 90, 45].map((h, i) => (
              <i key={i} className={i === 5 ? "hot" : ""} style={{ height: `${h}%` }} />
            ))}
          </div>
          <div className="chartLabels">
            <span>8a</span>
            <span>10a</span>
            <span>12p</span>
            <span>2p</span>
            <span>Now</span>
          </div>
          <hr />
          <p>
            <i /> Verified into custody <b>3</b>
          </p>
          <p>
            <i /> Claims reviewed <b>2</b>
          </p>
          <p>
            <i /> Handovers recorded <b>2</b>
          </p>
        </aside>
      </div>
      <div className="adminNotice">
        <Icon name="shield" />
        <p>
          <b>School-scoped access is active.</b> You can only manage records assigned to SEECS.
          Every action is added to the audit history.
        </p>
      </div>
    </div>
  );
}
function Dropoffs({ go }: { go: Go }) {
  const [selected, setSelected] = useState<number | null>(null),
    [verified, setVerified] = useState(false);
  return (
    <div className="adminPage">
      <div className="adminTitle">
        <div>
          <div className="eyebrow">Custody verification</div>
          <h1>Pending drop-offs</h1>
          <p>A report is not proof that an item reached the desk.</p>
        </div>
        <Button kind="secondary">Export queue</Button>
      </div>
      <div className="queue">
        <section>
          <div className="queueTools">
            <div>
              <Icon name="search" size={17} />
              <input placeholder="Search queue" />
            </div>
            <select>
              <option>All report sources</option>
            </select>
          </div>
          {deskRows.slice(0, 3).map((r, i) => (
            <button
              className={selected === i ? "selected" : ""}
              key={r[0]}
              onClick={() => {
                setSelected(i);
                setVerified(false);
              }}
            >
              <i>{["WA", "CAL", "BT"][i]}</i>
              <span>
                <small>{r[0]}</small>
                <b>{r[1]}</b>
                <em>
                  <Icon name="pin" size={13} /> SEECS Library foyer
                </em>
              </span>
              <span>
                <small>REPORTED</small>
                {r[4]}
              </span>
              <strong>Pending</strong>
              <Icon name="arrow" size={16} />
            </button>
          ))}
        </section>
        <aside className="verify">
          {selected === null ? (
            <div className="selectPrompt">
              <i>
                <Icon name="box" />
              </i>
              <h3>Select a reported item</h3>
              <p>Review the report and confirm whether the item is physically at your desk.</p>
            </div>
          ) : verified ? (
            <div className="verified">
              <i>
                <Icon name="check" />
              </i>
              <h2>Custody verified</h2>
              <p>The item is now listed publicly and can receive claims.</p>
              <Button onClick={() => go("register")}>Open item record</Button>
            </div>
          ) : (
            <>
              <div className="verifyTop">
                <em>Pending drop-off</em>
                <small>{deskRows[selected][0]}</small>
              </div>
              <h2>{deskRows[selected][1]}</h2>
              <p>Reported from SEECS Library foyer · {deskRows[selected][4]}</p>
              <hr />
              <dl>
                <div>
                  <dt>Category</dt>
                  <dd>{deskRows[selected][2]}</dd>
                </div>
                <div>
                  <dt>Reported by</dt>
                  <dd>{deskRows[selected][3]}</dd>
                </div>
                <div>
                  <dt>Assigned desk</dt>
                  <dd>SEECS Central Desk</dd>
                </div>
              </dl>
              <div className="notice">
                <Icon name="shield" />
                <p>Check the item is physically present and matches the public description.</p>
              </div>
              <Button onClick={() => setVerified(true)}>
                <Icon name="check" size={16} /> Item is present
              </Button>
              <Button kind="secondary">Record not found at desk</Button>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
function Records({ screen }: { screen: Screen }) {
  const copy: Record<string, [string, string, string]> = {
      register: ["Item register", "All verified items assigned to your desk.", "Register item"],
      claims: [
        "Claims & disputes",
        "Review private proof and flag contested ownership.",
        "Review next claim",
      ],
      handovers: ["Handovers", "Record secure collection and create receipts.", "Start handover"],
      audit: [
        "Item audit history",
        "A permanent record of desk actions and status changes.",
        "Export audit",
      ],
    },
    c = copy[screen];
  return (
    <div className="adminPage">
      <div className="adminTitle">
        <div>
          <div className="eyebrow">SEECS Central Desk</div>
          <h1>{c[0]}</h1>
          <p>{c[1]}</p>
        </div>
        <Button kind="yellow">
          <Icon name={screen === "audit" ? "activity" : "plus"} size={16} />
          {c[2]}
        </Button>
      </div>
      <div className="recordTools">
        <div>
          <Icon name="search" size={17} />
          <input placeholder={`Search ${c[0].toLowerCase()}`} />
        </div>
        <select>
          <option>All statuses</option>
        </select>
        <select>
          <option>All categories</option>
        </select>
        <button>
          <Icon name="filter" size={16} /> More filters
        </button>
      </div>
      <div className="dataTable">
        <header>
          <span>ITEM</span>
          <span>REPORTER / CLAIMANT</span>
          <span>LAST UPDATED</span>
          <span>STATUS</span>
          <span />
        </header>
        {deskRows.map((r, i) => (
          <div className="dataRow" key={r[0]}>
            <span>
              <i>{["WA", "CAL", "BT", "EB"][i]}</i>
              <em>
                <b>{r[1]}</b>
                <small>
                  {r[0]} · {r[2]}
                </small>
              </em>
            </span>
            <span>
              {r[3]}
              <small>{i % 2 ? "Student" : "SEECS community"}</small>
            </span>
            <span>
              {r[4]}
              <small>by Ayesha Khan</small>
            </span>
            <span>
              <strong className={`tag t${i}`}>{r[5]}</strong>
            </span>
            <button>•••</button>
          </div>
        ))}
      </div>
      <div className="pagination">
        <span>Showing 1–4 of 34 records</span>
        <div>
          <button disabled>Previous</button>
          <button>Next</button>
        </div>
      </div>
    </div>
  );
}

function App() {
  const [screen, setScreen] = useState<Screen>("landing");
  const go: Go = (s) => {
    setScreen(s);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  useEffect(() => {
    document.title = `Foundry · ${screen[0].toUpperCase() + screen.slice(1)}`;
  }, [screen]);
  if (screen === "landing") return <Landing go={go} />;
  if (screen === "signin") return <SignIn go={go} />;
  if (["home", "browse", "detail", "report", "activity"].includes(screen))
    return (
      <Shell screen={screen} go={go}>
        {screen === "home" ? (
          <Home go={go} />
        ) : screen === "browse" ? (
          <Browse go={go} />
        ) : screen === "detail" ? (
          <Detail go={go} />
        ) : screen === "report" ? (
          <Report go={go} />
        ) : (
          <Activity go={go} />
        )}
      </Shell>
    );
  return (
    <Shell admin screen={screen} go={go}>
      {screen === "admin" ? (
        <AdminHome go={go} />
      ) : screen === "dropoffs" ? (
        <Dropoffs go={go} />
      ) : (
        <Records screen={screen} />
      )}
    </Shell>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
