import Icon from './Icon.jsx'
import './Activity.css'

export default function Activity() {
  return (
    <>
      <header className="page-title">
        <h1>My activity</h1>
        <p>Keep track of your lost-item reports.</p>
      </header>
      <section className="activity-panel">
        <span className="icon-tile"><Icon name="activity" /></span>
        <div>
          <h2>Sign in to view your reports</h2>
          <a className="btn" href="/sign-in">
            Sign in <Icon name="arrow" />
          </a>
        </div>
      </section>
    </>
  )
}
