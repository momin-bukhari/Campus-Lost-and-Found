import Logo from '../../shared/ui/Logo.jsx'
import Icon from '../../shared/ui/Icon.jsx'
import heroPhoto from './desk.jpg'
import './Landing.css'

export default function Landing({ authError }) {
  return (
    <div className="landing">
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="publicNav">
        <Logo />
        <nav>
          <a href="/browse">Browse items</a>
          <a href="#how">How it works</a>
          <a className="btn" href="/sign-in">Sign in</a>
        </nav>
      </header>
      <main id="main" tabIndex={-1}>
        {authError && <p className="form-notice session-notice" role="status">{authError}</p>}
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
              <a className="btn yellow" href="/browse">
                Browse found items <Icon name="arrow" size={18} />
              </a>
              <a className="text-link" href="/report?type=lost">
                Report a lost item <Icon name="arrow" size={17} />
              </a>
            </div>
            <div className="trust">
              <span aria-hidden="true">
                <i>B</i>
                <i>S</i>
                <i>A</i>
              </span>
              <p>
                <b>Secure returns</b>
                <br />
                with help from campus staff
              </p>
            </div>
          </div>
          <div className="heroArt">
            <img src={heroPhoto} alt="Everyday items arranged on a desk" />
            <div className="foundToast">
              <i>
                <Icon name="check" size={17} />
              </i>
              <span>
                <small>EXAMPLE RETURN</small>
                <b>Keys found at C1</b>
                <em>Returned in under 2 hours</em>
              </span>
            </div>
            <strong>found!</strong>
          </div>
        </section>
        <div className="ticker">
          <b>Example campus finds</b>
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
        <Logo />
        <p>Helping good things find their way back.</p>
        <small>NUST Campus Services · 2026</small>
      </footer>
    </div>
  )
}
