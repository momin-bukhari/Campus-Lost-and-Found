import { useEffect, useState } from 'react'
import { useSession } from '../../shared/session/session.js'
import { recordHref } from '../activity/activityRoutes.js'
import Icon from '../../shared/ui/Icon.jsx'
import './ItemClaim.css'
import { claimFailure, claimInput, claimStatusLabel, claimUnavailable, createClaimSubmission } from './claimSubmission.js'

export default function ItemClaim({ item }) {
  const { api, user } = useSession()
  const [proof, setProof] = useState('')
  const [created, setCreated] = useState(null)
  const [failure, setFailure] = useState(null)
  const [invalid, setInvalid] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submission] = useState(() => createClaimSubmission(item.id))
  const claim = created ?? item.claim
  const unavailable = claimUnavailable(user, item, claim)
  const showForm = !unavailable && !failure?.blocked

  useEffect(() => () => submission.cancel(), [submission])

  async function submit(event) {
    event.preventDefault()
    if (!showForm || submitting) return
    if (!claimInput(proof)) {
      setInvalid(true)
      return
    }
    const request = submission.submit(api, proof)
    if (!request) return
    setFailure(null)
    setInvalid(false)
    setSubmitting(true)
    try {
      setCreated(await request)
      setProof('')
      setSubmitting(false)
    } catch (error) {
      if (error.name === 'AbortError') return
      setFailure(claimFailure(error))
      setSubmitting(false)
    }
  }

  return <section className="item-claim" aria-labelledby="item-claim-title">
    <h2 id="item-claim-title">{created ? 'Claim submitted' : 'Claim this item'}</h2>
    {claim && <p role={created ? 'status' : undefined}>Your claim status: <strong>{claimStatusLabel(claim.status)}</strong></p>}
    {claim?.status === 'ACTIVE' ? <p>
      Staff at {item.desk?.name ?? 'the custody desk'} will review your private proof.
      Wait for their confirmation before arranging collection.
    </p> : unavailable && <p>{unavailable}</p>}
    {claim && <a className="text-link" href={recordHref('claims', claim.id)}>View your claim</a>}
    {failure && <p className="form-notice" role="alert">{failure.message}</p>}
    {showForm && <form onSubmit={submit}>
      <p className="item-claim-privacy"><Icon name="shield" />
        Ownership proof is private and reviewed by authorized desk staff.</p>
      <div className="field">
        <label htmlFor="claim-proof">Private proof of ownership</label>
        <textarea id="claim-proof" value={proof} onChange={(event) => { setProof(event.target.value); setInvalid(false) }}
          rows={4} aria-describedby="claim-proof-help" aria-invalid={invalid || undefined} readOnly={submitting} />
      </div>
      <p id="claim-proof-help">Use 10–300 characters. Describe an identifying detail that is absent from the listing.</p>
      {invalid && <p className="form-notice" role="alert">Enter between 10 and 300 characters of private ownership proof.</p>}
      <button type="submit" className="btn yellow" disabled={submitting}>
        {submitting ? 'Submitting claim…' : 'Submit claim for review'}
      </button>
    </form>}
  </section>
}
