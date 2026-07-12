import { useEffect, useMemo, useRef, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import {
  API,
  appendChatMessage,
  fetchHcps,
  fetchHcpContext,
  fetchInteractions,
  fetchDraftFollowUp,
  fetchNextBestAction,
  runLogInteractionTool,
  sendChat,
  setSelectedHcpId,
} from './store'

const defaultForm = {
  hcp_id: 0,
  interaction_type: '',
  interaction_date: '',
  interaction_time: '',
  attendees: '',
  topics_discussed: '',
  voice_note_consent: false,
  voice_note_summary: '',
  materials_shared: '',
  samples_distributed: '',
  sentiment: '',
  hcp_sentiment: '',
  next_step: '',
  follow_up_actions: '',
  outcomes: '',
}

const MATERIAL_SUGGESTIONS = ['Brochure', 'Clinical deck', 'Product sample', 'Pricing sheet']
const SAMPLE_SUGGESTIONS = ['Sample pack A', 'Sample pack B', 'Starter kit']
function TagList({ title, items, onAdd, placeholder, suggestions = [], listId }) {
  const [value, setValue] = useState('')

  const submit = (event) => {
    event.preventDefault()
    if (!value.trim()) return
    onAdd(value.trim())
    setValue('')
  }

  return (
    <section className="inline-card">
      <div className="inline-card-head">
        <strong>{title}</strong>
        <span>{items.length} items</span>
      </div>
      <div className="tag-form">
        <input list={listId} value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} />
        <button type="button" onClick={submit}>Add</button>
      </div>
      {suggestions.length ? (
        <datalist id={listId}>
          {suggestions.map((item) => (
            <option key={item} value={item} />
          ))}
        </datalist>
      ) : null}
      <div className="tag-list">
        {items.length === 0 ? <small>No items added</small> : items.map((item, index) => <span key={`${item}-${index}`}>{item}</span>)}
      </div>
    </section>
  )
}

export default function App() {
  const dispatch = useDispatch()
  const { hcps, interactions, selectedHcpId, chatMessages, chatWorking } = useSelector((state) => state.crm)
  const recorderRef = useRef(null)
  const recognitionRef = useRef(null)
  const streamRef = useRef(null)
  const recordingSessionRef = useRef(0)
  const recordingActiveRef = useRef(false)
  const recognitionRestartRef = useRef(false)
  const recordingBaseTextRef = useRef('')
  const liveTranscriptRef = useRef('')
  const chatLogRef = useRef(null)
  const [hcpSearch, setHcpSearch] = useState('')
  const [form, setForm] = useState(defaultForm)
  const [chatInput, setChatInput] = useState('')
  const [materials, setMaterials] = useState([])
  const [samples, setSamples] = useState([])
  const [toolNote, setToolNote] = useState('')
  const [formError, setFormError] = useState('')
  const [showHcpSuggestions, setShowHcpSuggestions] = useState(false)
  const [isRecordingTopics, setIsRecordingTopics] = useState(false)
  const [recordingSupported, setRecordingSupported] = useState(true)
  const [transcriptPreview, setTranscriptPreview] = useState('')
  const [expandedInteractionId, setExpandedInteractionId] = useState(null)
  const [expandedUpdateHistoryId, setExpandedUpdateHistoryId] = useState(null)
  const [visibleInteractionCount, setVisibleInteractionCount] = useState(5)
  const [followUpSuggestions, setFollowUpSuggestions] = useState([])
  const [followUpStatus, setFollowUpStatus] = useState('idle')

  const resetInteractionForm = () => {
    setForm(defaultForm)
    setHcpSearch('')
    setSelectedHcpId(null)
    setMaterials([])
    setSamples([])
    setTranscriptPreview('')
    setFormError('')
    setShowHcpSuggestions(false)
  }

  useEffect(() => {
    dispatch(fetchHcps())
  }, [dispatch])

  useEffect(() => {
    dispatch(fetchInteractions())
  }, [dispatch])

  useEffect(() => {
    if (selectedHcpId) {
      dispatch(fetchInteractions(selectedHcpId))
      setForm((current) => ({ ...current, hcp_id: selectedHcpId }))
      setVisibleInteractionCount(5)
    }
  }, [dispatch, selectedHcpId])

  const sortedInteractions = useMemo(
    () => [...interactions].sort((left, right) => new Date(right.created_at).getTime() - new Date(left.created_at).getTime()),
    [interactions],
  )
  const visibleInteractions = useMemo(
    () => sortedInteractions.slice(0, visibleInteractionCount),
    [sortedInteractions, visibleInteractionCount],
  )

  const selectedHcp = useMemo(() => hcps.find((hcp) => hcp.id === selectedHcpId), [hcps, selectedHcpId])
  const activeHcpId = useMemo(() => {
    if (selectedHcpId) return selectedHcpId
    const exactMatch = hcps.find((hcp) => hcp.name.toLowerCase() === hcpSearch.trim().toLowerCase())
    return exactMatch?.id || null
  }, [selectedHcpId, hcpSearch, hcps])
  const activeHcpName = useMemo(() => {
    if (selectedHcp?.name) return selectedHcp.name
    const exactMatch = hcps.find((hcp) => hcp.name.toLowerCase() === hcpSearch.trim().toLowerCase())
    return exactMatch?.name || hcpSearch.trim()
  }, [selectedHcp, hcpSearch, hcps])
  const getHcpName = (interaction) => {
    if (interaction?.hcp_name) return interaction.hcp_name
    const matched = hcps.find((hcp) => hcp.id === interaction.hcp_id)
    return matched?.name || `HCP ${interaction.hcp_id}`
  }
  const previousHcpSelections = useMemo(() => {
    const term = hcpSearch.trim().toLowerCase()
    const seen = new Set()
    const items = []

    interactions.forEach((interaction) => {
      const name = getHcpName(interaction)
      const specialty = hcps.find((hcp) => hcp.id === interaction.hcp_id)?.specialty || ''
      const territory = hcps.find((hcp) => hcp.id === interaction.hcp_id)?.territory || ''
      if (!name || seen.has(String(interaction.hcp_id))) return
      if (term && ![name, specialty, territory].some((value) => value.toLowerCase().includes(term))) return
      seen.add(String(interaction.hcp_id))
      items.push({ id: interaction.hcp_id, name, specialty, territory })
    })

    return items
  }, [hcpSearch, interactions, hcps])
  const visibleHcps = useMemo(() => {
    const term = hcpSearch.trim().toLowerCase()
    if (!term) return previousHcpSelections
    return previousHcpSelections.filter((hcp) => [hcp.name, hcp.specialty, hcp.territory].some((value) => value.toLowerCase().includes(term)))
  }, [hcpSearch, previousHcpSelections])

  useEffect(() => {
    if (selectedHcp?.name) {
      setHcpSearch(selectedHcp.name)
    }
  }, [selectedHcp])

  useEffect(() => {
    let cancelled = false

    const loadFollowUps = async () => {
      if (!activeHcpId) {
        setFollowUpSuggestions([])
        setFollowUpStatus('idle')
        return
      }

      setFollowUpStatus('loading')
      try {
        const [draftResult, nextResult] = await Promise.all([
          dispatch(fetchDraftFollowUp(activeHcpId)),
          dispatch(fetchNextBestAction(activeHcpId)),
        ])

        if (cancelled) return

        const items = []
        if (draftResult.payload?.draft) items.push(`Follow-up: ${draftResult.payload.draft}`)
        if (nextResult.payload?.recommendation) items.push(`Next best: ${nextResult.payload.recommendation}`)
        if (activeHcpName) items.push(`Check in with ${activeHcpName} next week.`)

        setFollowUpSuggestions(items)
        setFollowUpStatus('idle')
      } catch {
        if (!cancelled) {
          setFollowUpSuggestions([activeHcpName ? `Check in with ${activeHcpName} next week.` : 'Select an HCP to see follow-up suggestions.'])
          setFollowUpStatus('error')
        }
      }
    }

    loadFollowUps()

    return () => {
      cancelled = true
    }
  }, [activeHcpId, activeHcpName, dispatch])

  useEffect(() => {
    if (!chatLogRef.current) return
    chatLogRef.current.scrollTop = chatLogRef.current.scrollHeight
  }, [chatMessages, toolNote])

  const updateMaterials = (item) => setMaterials((current) => [...current, item])
  const updateSamples = (item) => setSamples((current) => [...current, item])

  const formatAssistantSummary = (patch) => {
    if (!patch || typeof patch !== 'object') return ''

    const labels = {
      hcp_name: 'HCP Name',
      hcp_id: 'HCP',
      interaction_type: 'Interaction Type',
      interaction_date: 'Date',
      interaction_time: 'Time',
      attendees: 'Attendees',
      topics_discussed: 'Topics Discussed',
      sentiment: 'Sentiment',
      hcp_sentiment: 'HCP Sentiment',
      materials_shared: 'Materials Shared',
      samples_distributed: 'Samples Distributed',
      next_step: 'Next Step',
      follow_up_actions: 'Follow-up Actions',
      outcomes: 'Outcomes',
      voice_note_consent: 'Voice Note Consent',
      voice_note_summary: 'Voice Note Summary',
    }

    const lines = Object.entries(patch)
      .filter(([key, value]) => labels[key] && value !== undefined && value !== null && value !== '')
      .map(([key, value]) => `• ${labels[key]}: ${Array.isArray(value) ? value.join(', ') : String(value)}`)

    return lines.length ? `AI filled these fields:\n${lines.join('\n')}` : ''
  }

  const interactionLabels = {
    attendees: 'Attendees',
    topics_discussed: 'Topics Discussed',
    hcp_sentiment: 'HCP Sentiment',
    materials_shared: 'Materials Shared',
    samples_distributed: 'Samples Distributed',
    next_step: 'Next Step',
    follow_up_actions: 'Follow-up Actions',
    outcomes: 'Outcomes',
    created_at: 'Created At',
    updated_at: 'Updated At',
  }

  const interactionFields = [
    'attendees',
    'hcp_sentiment',
    'topics_discussed',
    'materials_shared',
    'samples_distributed',
    'next_step',
    'follow_up_actions',
    'outcomes',
    'created_at',
    'updated_at',
  ]

  const compactFields = new Set(['hcp_sentiment'])
  const fullWidthFields = new Set(['topics_discussed', 'materials_shared', 'samples_distributed', 'next_step', 'follow_up_actions', 'outcomes'])

  const renderInteractionValue = (value) => {
    if (typeof value === 'boolean') return value ? 'Yes' : 'No'
    if (!value) return '—'
    return String(value)
  }

  const parseUpdateHistory = (item) => {
    if (!item?.update_history) return []
    if (Array.isArray(item.update_history)) return item.update_history
    try {
      const parsed = JSON.parse(item.update_history)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }

  const formatCreatedUpdated = (item) => {
    const created = item.created_at ? new Date(item.created_at) : null
    const updated = item.updated_at ? new Date(item.updated_at) : null
    const createdText = created && !Number.isNaN(created.getTime()) ? created.toLocaleString() : ''
    const updatedText = updated && !Number.isNaN(updated.getTime()) ? updated.toLocaleString() : ''
    return { createdText, updatedText }
  }

  const formatFollowUpAction = (item) => {
    const action = item.follow_up_actions?.trim()
    return { action }
  }

  const sentimentMeta = {
    positive: { emoji: '🙂', label: 'Positive' },
    neutral: { emoji: '😐', label: 'Neutral' },
    negative: { emoji: '🙁', label: 'Negative' },
  }

  const formatSentiment = (value) => {
    const meta = sentimentMeta[String(value || '').toLowerCase()]
    if (!meta) return ''
    return `${meta.emoji} ${meta.label}`
  }

  const formatVisitBadge = (item) => {
    const raw = item.interaction_date || item.created_at || ''
    const parsed = raw ? new Date(raw) : null
    if (!parsed || Number.isNaN(parsed.getTime())) {
      return { month: 'VISIT', day: '—' }
    }

    return {
      month: parsed.toLocaleString('en-US', { month: 'short' }).toUpperCase(),
      day: parsed.toLocaleString('en-US', { day: 'numeric' }),
    }
  }

  const resolveActiveHcpId = () => {
    if (selectedHcpId) return selectedHcpId
    const exactMatch = hcps.find((hcp) => hcp.name.toLowerCase() === hcpSearch.trim().toLowerCase())
    if (exactMatch) return exactMatch.id
    if (form.hcp_id) return form.hcp_id
    return null
  }

  const normalizeTimeValue = (value) => {
    const text = String(value || '').trim()
    if (!text) return ''
    const match = text.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i)
    if (!match) return text
    let hour = Number(match[1])
    const minute = match[2] ? Number(match[2]) : 0
    const meridiem = match[3]?.toLowerCase()
    if (meridiem === 'pm' && hour !== 12) hour += 12
    if (meridiem === 'am' && hour === 12) hour = 0
    return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
  }

  const applyAssistantPatch = (patch) => {
    if (!patch || typeof patch !== 'object') return

    const nextPatch = { ...patch }
    const formPatch = {
      interaction_type: nextPatch.interaction_type,
      interaction_date: nextPatch.interaction_date,
      interaction_time: nextPatch.interaction_time,
      attendees: nextPatch.attendees,
      topics_discussed: nextPatch.topics_discussed,
      voice_note_consent: nextPatch.voice_note_consent,
      voice_note_summary: nextPatch.voice_note_summary,
      materials_shared: nextPatch.materials_shared,
      samples_distributed: nextPatch.samples_distributed,
      sentiment: nextPatch.sentiment,
      hcp_sentiment: nextPatch.hcp_sentiment,
      next_step: nextPatch.next_step,
      follow_up_actions: nextPatch.follow_up_actions,
      outcomes: nextPatch.outcomes,
      hcp_id: nextPatch.hcp_id,
    }
    const nextHcpId = nextPatch.hcp_id ?? null
    const nextHcpName = nextPatch.hcp_name || ''
    const matchedHcp = nextHcpName
      ? hcps.find((hcp) => hcp.name.toLowerCase() === nextHcpName.trim().toLowerCase())
      : null
    const resolvedHcpId = nextHcpId || matchedHcp?.id || 0

    if (nextHcpId) {
      dispatch(setSelectedHcpId(nextHcpId))
    } else if (matchedHcp) {
      dispatch(setSelectedHcpId(matchedHcp.id))
    } else if (nextHcpName) {
      dispatch(setSelectedHcpId(null))
    }

    if (nextHcpName) {
      setHcpSearch(nextHcpName)
    } else if (nextHcpId) {
      const matched = hcps.find((hcp) => hcp.id === nextHcpId)
      if (matched) setHcpSearch(matched.name)
    }

    const sentiment = nextPatch.hcp_sentiment || nextPatch.sentiment
    const materialsShared = nextPatch.materials_shared
    const samplesDistributed = nextPatch.samples_distributed

    setForm((current) => ({
      ...current,
      ...Object.fromEntries(Object.entries(formPatch).filter(([, value]) => value !== undefined)),
      hcp_id: nextHcpName ? resolvedHcpId : nextHcpId || current.hcp_id,
      hcp_sentiment: sentiment || current.hcp_sentiment,
      interaction_time: normalizeTimeValue(nextPatch.interaction_time || current.interaction_time),
    }))

    if (materialsShared !== undefined) {
      setMaterials(
        String(materialsShared)
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
      )
    }

    if (samplesDistributed !== undefined) {
      setSamples(
        String(samplesDistributed)
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
      )
    }
  }

  const clearRecordingState = () => {
    recognitionRef.current = null
    streamRef.current = null
    recorderRef.current = null
  }

  const toggleTopicRecording = async () => {
    if (isRecordingTopics) {
      recordingActiveRef.current = false
      recognitionRestartRef.current = false
      setIsRecordingTopics(false)
      setToolNote('Live transcription stopped.')
      recognitionRef.current?.stop?.()
      recorderRef.current?.stop?.()
      return
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (SpeechRecognition) {
      if (!navigator.mediaDevices?.getUserMedia) {
        setRecordingSupported(false)
        setToolNote('Audio recording is not supported in this browser.')
        return
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
        const recorder = new MediaRecorder(stream)
        const sessionId = recordingSessionRef.current + 1
        recordingSessionRef.current = sessionId
        const chunks = []

        recordingBaseTextRef.current = form.topics_discussed.trim()
        liveTranscriptRef.current = ''
        setTranscriptPreview('')

        const recognition = new SpeechRecognition()
        recognition.continuous = true
        recognition.interimResults = true
        recognition.lang = 'en-US'

        recognition.onresult = (event) => {
          if (recordingSessionRef.current !== sessionId) return

          let finalTranscript = ''
          let interimTranscript = ''

          for (let index = event.resultIndex; index < event.results.length; index += 1) {
            const result = event.results[index]
            const text = result[0]?.transcript || ''
            if (result.isFinal) {
              finalTranscript += text
            } else {
              interimTranscript += text
            }
          }

          if (finalTranscript.trim()) {
            liveTranscriptRef.current = [liveTranscriptRef.current, finalTranscript.trim()].filter(Boolean).join(' ').trim()
            setForm((draft) => ({
              ...draft,
              topics_discussed: [recordingBaseTextRef.current, liveTranscriptRef.current].filter(Boolean).join(' ').trim(),
            }))
          }

          setTranscriptPreview([liveTranscriptRef.current, interimTranscript.trim()].filter(Boolean).join(' ').trim())
        }

        recognition.onerror = () => {
          if (recordingSessionRef.current !== sessionId) return
          setToolNote('Could not capture voice input.')
          setIsRecordingTopics(false)
          recordingActiveRef.current = false
          recognitionRestartRef.current = false
          recordingSessionRef.current += 1
          stream.getTracks().forEach((track) => track.stop())
          clearRecordingState()
        }

        recognition.onend = () => {
          if (recordingSessionRef.current === sessionId && recognitionRestartRef.current && recordingActiveRef.current) {
            recognition.start()
            return
          }
          if (recordingSessionRef.current === sessionId) {
            recognitionRef.current = null
          }
        }

        recorder.ondataavailable = (event) => {
          if (event.data.size > 0) chunks.push(event.data)
        }

        recorder.onstop = async () => {
          stream.getTracks().forEach((track) => track.stop())
          streamRef.current = null
          recorderRef.current = null

          if (recordingSessionRef.current !== sessionId) return
          if (chunks.length === 0) {
            setIsRecordingTopics(false)
            recordingActiveRef.current = false
            recognitionRestartRef.current = false
            setToolNote('No speech detected in the recording.')
            return
          }

          const audioBlob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' })
          const formData = new FormData()
          formData.append('file', audioBlob, 'topics.webm')

          try {
            const response = await fetch(`${API}/transcribe-audio`, {
              method: 'POST',
              body: formData,
            })
            const data = await response.json()
            if (recordingSessionRef.current !== sessionId) return

            const transcript = (data.text || '').trim()
            if (!transcript) {
              setToolNote('No speech detected in the recording.')
              return
            }

            const combined = [recordingBaseTextRef.current, transcript].filter(Boolean).join(' ').trim()
            setTranscriptPreview(transcript)
            setForm((draft) => ({ ...draft, topics_discussed: combined }))
            setToolNote('Voice note transcribed into Topics Discussed.')
          } catch {
            setToolNote('Could not transcribe the recording.')
          } finally {
            setIsRecordingTopics(false)
            recordingActiveRef.current = false
            recognitionRestartRef.current = false
            recognitionRef.current = null
            clearRecordingState()
          }
        }

        recognitionRef.current = recognition
        recorderRef.current = recorder
        streamRef.current = stream
        recordingActiveRef.current = true
        recognitionRestartRef.current = true
        setIsRecordingTopics(true)
        setToolNote('Live transcription running.')
        recognition.start()
        recorder.start()
        return
      } catch {
        setToolNote('Please allow microphone access to use voice input.')
        return
      }
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setRecordingSupported(false)
      setToolNote('Audio recording is not supported in this browser.')
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      const recorder = new MediaRecorder(stream)

      const sessionId = recordingSessionRef.current + 1
      recordingSessionRef.current = sessionId
      const chunks = []

      recordingBaseTextRef.current = form.topics_discussed.trim()
      setTranscriptPreview('')
      setToolNote('Live speech recognition is not supported here, using upload transcription.')

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data)
      }

      recorder.onstop = async () => {
        setIsRecordingTopics(false)
        recordingActiveRef.current = false
        recognitionRestartRef.current = false
        stream.getTracks().forEach((track) => track.stop())
        streamRef.current = null
        clearRecordingState()

        if (recordingSessionRef.current !== sessionId) return
        if (chunks.length === 0) {
          setToolNote('No speech detected in the recording.')
          return
        }

        const audioBlob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' })
        const formData = new FormData()
        formData.append('file', audioBlob, 'topics.webm')

        try {
          const response = await fetch(`${API}/transcribe-audio`, {
            method: 'POST',
            body: formData,
          })
          const data = await response.json()
          if (recordingSessionRef.current !== sessionId) return

          const transcript = (data.text || '').trim()
          if (!transcript) {
            setToolNote('No speech detected in the recording.')
            return
          }

          const combined = [recordingBaseTextRef.current, transcript].filter(Boolean).join(' ').trim()
          setTranscriptPreview(transcript)
          setForm((draft) => ({ ...draft, topics_discussed: combined }))
          setToolNote('Voice note transcribed into Topics Discussed.')
        } catch {
          setToolNote('Could not transcribe the recording.')
        }
      }

      recorder.onerror = () => {
        setIsRecordingTopics(false)
        recordingActiveRef.current = false
        recognitionRestartRef.current = false
        stream.getTracks().forEach((track) => track.stop())
        clearRecordingState()
        setToolNote('Could not capture voice input.')
      }

      recorderRef.current = recorder
      setIsRecordingTopics(true)
      recorder.start()
    } catch {
      setToolNote('Please allow microphone access to use voice input.')
    }
  }

  const handleLogSubmit = async (event) => {
    event.preventDefault()
    const typedHcpName = hcpSearch.trim()
    if (!selectedHcpId && !typedHcpName) {
      setFormError('HCP Name is required.')
      return
    }
    setFormError('')
    const response = await dispatch(
      runLogInteractionTool({
        ...form,
        interaction_time: normalizeTimeValue(form.interaction_time),
        hcp_id: selectedHcpId || 0,
        hcp_name: typedHcpName,
        materials_shared: materials.join(', '),
        samples_distributed: samples.join(', '),
        voice_note_summary: '',
      }),
    )
    if (response.payload?.interaction_id) {
      dispatch(fetchHcps())
      resetInteractionForm()
      setToolNote(`Logged interaction ${response.payload.interaction_id}`)
      recordingSessionRef.current += 1
      recordingBaseTextRef.current = ''
      setTranscriptPreview('')
      liveTranscriptRef.current = ''
      recordingActiveRef.current = false
      recognitionRestartRef.current = false
    }
  }

  const handleChatSubmit = async (event) => {
    event.preventDefault()
    if (!chatInput.trim() || chatWorking) return
    const message = chatInput.trim()
    setChatInput('')
    dispatch(appendChatMessage({ role: 'user', content: message }))
    const response = await dispatch(sendChat({ message }))
    const toolResult = response.payload?.tool_result || {}
    const toolPatch = toolResult.patch || toolResult.updated_fields || toolResult
    if (toolPatch) {
      applyAssistantPatch(toolPatch)
      const summary = formatAssistantSummary(toolPatch)
      if (summary) {
        dispatch(appendChatMessage({ role: 'assistant', content: summary }))
      }
    }
  }

  const handleHcpContext = async () => {
    const hcpId = resolveActiveHcpId()
    if (!hcpId) return
    const response = await dispatch(fetchHcpContext(hcpId))
    const payload = response.payload
    const text = payload?.hcp
      ? `HCP Context:\n${payload.hcp.name} • ${payload.hcp.specialty} • ${payload.hcp.territory}`
      : 'No HCP context found.'
    dispatch(appendChatMessage({ role: 'assistant', content: text }))
  }

  const handleNextBestAction = async () => {
    const hcpId = resolveActiveHcpId()
    if (!hcpId) return
    const response = await dispatch(fetchNextBestAction(hcpId))
    const recommendation = response.payload?.recommendation
    dispatch(appendChatMessage({ role: 'assistant', content: recommendation ? `Next Best Action:\n${recommendation}` : 'No recommendation available.' }))
  }

  const handleDraftFollowUp = async () => {
    const hcpId = resolveActiveHcpId()
    if (!hcpId) return
    const response = await dispatch(fetchDraftFollowUp(hcpId))
    const draft = response.payload?.draft
    dispatch(appendChatMessage({ role: 'assistant', content: draft ? `Draft Follow-up:\n${draft}` : 'No follow-up draft available.' }))
  }

  return (
    <div className="screen">
      <header className="screen-header">
          <div>
            <p className="eyebrow">AI-first CRM / HCP module</p>
            <h1>Log HCP Interaction</h1>
          </div>
      </header>

      <main className="screen-grid">
        <section className="panel form-panel">
          <div className="panel-title">
            <h2>Interaction Details</h2>
          </div>

          <form className="field-grid" onSubmit={handleLogSubmit}>
            <div className="full top-form-row">
              <label className="hcp-name-field">
                <span>HCP Name</span>
                <input
                  list="hcp-options"
                  value={hcpSearch}
                  onChange={(e) => {
                    const value = e.target.value
                    setHcpSearch(value)
                    setShowHcpSuggestions(true)
                    const matched = hcps.find((hcp) => hcp.name.toLowerCase() === value.trim().toLowerCase())
                    if (matched) {
                      dispatch(setSelectedHcpId(matched.id))
                    } else if (selectedHcp?.name?.toLowerCase() !== value.trim().toLowerCase()) {
                      dispatch(setSelectedHcpId(null))
                    }
                  }}
                  onFocus={() => setShowHcpSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowHcpSuggestions(false), 120)}
                  placeholder="Search or type HCP name..."
                />
                {formError ? <small className="form-error">{formError}</small> : null}
                {showHcpSuggestions && hcpSearch.trim() ? (
                  <div className="hcp-suggestions" role="listbox" aria-label="HCP suggestions">
                    {visibleHcps.slice(0, 6).map((hcp) => (
                      <button
                        key={hcp.id}
                        type="button"
                        className="hcp-suggestion"
                        onMouseDown={(e) => {
                          e.preventDefault()
                          setHcpSearch(hcp.name)
                          dispatch(setSelectedHcpId(hcp.id))
                          setShowHcpSuggestions(false)
                        }}
                        onClick={() => {
                          setHcpSearch(hcp.name)
                        }}
                      >
                        <strong>{hcp.name}</strong>
                        <span>{hcp.specialty}</span>
                      </button>
                    ))}
                    {visibleHcps.length === 0 ? <div className="hcp-suggestion-empty">No matches</div> : null}
                  </div>
                ) : null}
                <datalist id="hcp-options">
                  {visibleHcps.map((hcp) => (
                    <option key={hcp.id} value={hcp.name} />
                  ))}
                </datalist>
              </label>

              <label className="interaction-type-field">
                <span>Interaction Type</span>
                <select value={form.interaction_type} onChange={(e) => setForm({ ...form, interaction_type: e.target.value })}>
                  <option value="" disabled>
                    Select interaction type
                  </option>
                  <option>Meeting</option>
                  <option>Call</option>
                  <option>Email</option>
                </select>
              </label>

              <div className="date-time-row">
                <label className="date-time-field">
                  <span>Date</span>
                  <input type="date" value={form.interaction_date} onChange={(e) => setForm({ ...form, interaction_date: e.target.value })} />
                </label>
                <label className="date-time-field">
                  <span>Time</span>
                  <input type="time" value={form.interaction_time} onChange={(e) => setForm({ ...form, interaction_time: e.target.value })} />
                </label>
              </div>
            </div>

            <label className="full">
              <span>Attendees</span>
              <input value={form.attendees} onChange={(e) => setForm({ ...form, attendees: e.target.value })} placeholder="Enter names or search..." />
            </label>

              <label className="full">
                <span>Topics Discussed</span>
                <div className="voice-field">
                  <textarea rows="3" value={form.topics_discussed} onChange={(e) => setForm({ ...form, topics_discussed: e.target.value })} placeholder="Enter key discussion points..." />
                <button
                  type="button"
                  className={`mic-button ${isRecordingTopics ? 'active' : ''}`}
                  onClick={toggleTopicRecording}
                  aria-label={isRecordingTopics ? 'Stop voice recording' : 'Start voice recording'}
                  title={isRecordingTopics ? 'Stop voice recording' : 'Start voice recording'}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 15.5a3.5 3.5 0 0 0 3.5-3.5V6a3.5 3.5 0 1 0-7 0v6a3.5 3.5 0 0 0 3.5 3.5Zm5-3.5a1 1 0 0 0-2 0 3 3 0 0 1-6 0 1 1 0 0 0-2 0 5 5 0 0 0 4 4.9V19H9a1 1 0 0 0 0 2h6a1 1 0 0 0 0-2h-2v-2.1a5 5 0 0 0 4-4.9Z" />
                  </svg>
                </button>
                {recordingSupported ? <small className="voice-hint">Click mic, speak, then stop to insert text here.</small> : null}
                {transcriptPreview ? <div className="live-transcript">Transcript: {transcriptPreview}</div> : null}
                </div>
              </label>

            <section className="full materials-section">
              <div className="panel-title compact">
                <h2>Materials Shared / Samples Distributed</h2>
              </div>
              <div className="materials-grid">
                <TagList title="Materials Shared" items={materials} onAdd={updateMaterials} placeholder="Search/Add" suggestions={MATERIAL_SUGGESTIONS} listId="materials-suggestions" />
                <TagList title="Samples Distributed" items={samples} onAdd={updateSamples} placeholder="Add Sample" suggestions={SAMPLE_SUGGESTIONS} listId="samples-suggestions" />
              </div>
            </section>

            <section className="full sentiment-block">
              <strong>Observed / Inferred HCP Sentiment</strong>
              <div className="radio-row">
                {[
                  { value: 'positive', emoji: '🙂', label: 'Positive' },
                  { value: 'neutral', emoji: '😐', label: 'Neutral' },
                  { value: 'negative', emoji: '🙁', label: 'Negative' },
                ].map((item) => (
                  <label key={item.value} className="sentiment-option">
                    <input type="radio" name="hcp_sentiment" checked={form.hcp_sentiment === item.value} onChange={() => setForm({ ...form, hcp_sentiment: item.value })} />
                    <span>{item.emoji}</span>
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
            </section>

            <label className="full">
              <span>Outcomes</span>
              <textarea rows="3" value={form.outcomes || ''} onChange={(e) => setForm({ ...form, outcomes: e.target.value })} placeholder="Key outcomes or agreements..." />
            </label>

            <label className="full">
              <span>Follow-up Actions</span>
              <textarea rows="3" value={form.follow_up_actions} onChange={(e) => setForm({ ...form, follow_up_actions: e.target.value })} placeholder="Enter next steps or tasks..." />
            </label>

            <section className="full suggestions-block">
              <strong>AI Suggested Follow-ups</strong>
              {followUpStatus === 'loading' ? <small className="follow-up-loading">Loading suggestions...</small> : null}
              <ul>
                {(followUpSuggestions.length ? followUpSuggestions : ['Select an HCP to see follow-up suggestions.']).map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </section>

            <div className="full action-row">
              <button className="primary-btn" type="submit">Log Interaction</button>
            </div>
          </form>

          <div className="history-card">
            <div className="panel-title">
              <h2>Recent Interaction Summary</h2>
            </div>
            <div className="history-list">
              {visibleInteractions.map((item) => (
                <article key={item.id} className={expandedInteractionId === item.id ? 'expanded' : ''}>
                  <button
                    type="button"
                    className="history-row-toggle"
                    aria-expanded={expandedInteractionId === item.id}
                    onClick={() => setExpandedInteractionId((current) => (current === item.id ? null : item.id))}
                  >
                    <div className="visit-badge">
                      <span>{formatVisitBadge(item).month}</span>
                      <strong>{formatVisitBadge(item).day}</strong>
                    </div>
                    <div className="visit-main">
                      <div className="visit-title-row">
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M7 2a1 1 0 0 1 1 1v1h8V3a1 1 0 1 1 2 0v1h1.5A2.5 2.5 0 0 1 22 6.5v13A2.5 2.5 0 0 1 19.5 22h-15A2.5 2.5 0 0 1 2 19.5v-13A2.5 2.5 0 0 1 4.5 4H6V3a1 1 0 0 1 1-1Zm12 8H5v9.5a.5.5 0 0 0 .5.5h13a.5.5 0 0 0 .5-.5V10ZM19.5 6h-15a.5.5 0 0 0-.5.5V8h16V6.5a.5.5 0 0 0-.5-.5Z" />
                        </svg>
                        <strong>{item.interaction_type}</strong>
                      </div>
                      <span>{getHcpName(item)}</span>
                    </div>
                    <div className="visit-time-wrap">
                      <div className="visit-time-pill">{item.interaction_time || '—'}</div>
                      <span className="visit-toggle-arrow" aria-hidden="true">
                        <svg viewBox="0 0 24 24">
                          <path d="M7.4 9.4a1 1 0 0 1 1.4 0L12 12.6l3.2-3.2a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 0-1.4Z" />
                        </svg>
                      </span>
                    </div>
                  </button>
                  {expandedInteractionId === item.id ? (
                    <div className="expanded-visit-panel">
                      <div className="history-details compact">
                      {interactionFields.filter((key) => key !== 'created_at' && key !== 'updated_at').map((key) => {
                        if (key === 'follow_up_actions') {
                          const { action } = formatFollowUpAction(item)
                          if (!action) return null
                          return (
                            <div key={key} className="history-detail-row full-width follow-up-inline">
                              <strong>{interactionLabels[key]}</strong>
                              <div className="follow-up-row-content">
                                <span className="follow-up-action-text">{action}</span>
                              </div>
                            </div>
                          )
                        }

                        if (key === 'hcp_sentiment') {
                          const value = formatSentiment(item[key])
                          if (!value) return null
                          return (
                            <div key={key} className="history-detail-row compact">
                              <strong>{interactionLabels[key]}</strong>
                              <span>{value}</span>
                            </div>
                          )
                        }

                        const value = item[key]
                        if (value === undefined || value === null || value === '') return null
                        return (
                          <div key={key} className={`history-detail-row ${fullWidthFields.has(key) ? 'full-width' : compactFields.has(key) ? 'compact' : ''}`}>
                            <strong>{interactionLabels[key]}</strong>
                            <span>{renderInteractionValue(value)}</span>
                          </div>
                        )
                      })}
                      {(() => {
                        const { createdText, updatedText } = formatCreatedUpdated(item)
                        if (!createdText && !updatedText) return null
                        const updateHistory = parseUpdateHistory(item)
                        const latestUpdate = updateHistory[updateHistory.length - 1]
                        const latestUpdateText = latestUpdate?.updated_at ? new Date(latestUpdate.updated_at).toLocaleString() : updatedText
                        return (
                          <div className="history-detail-row full-width meta-row">
                            <strong>Timing</strong>
                            <div className="timing-chips">
                              {createdText ? (
                                <div className="timing-block created">
                                  <strong>Created</strong>
                                  <span>{createdText}</span>
                                </div>
                              ) : null}
                              {updatedText ? (
                                <button
                                  type="button"
                                  className="timing-block updated timing-block-button"
                                  onClick={() => setExpandedUpdateHistoryId((current) => (current === item.id ? null : item.id))}
                                >
                                  <strong>Updated ({updateHistory.length})</strong>
                                  <span>{latestUpdateText}</span>
                                </button>
                              ) : null}
                            </div>
                            {expandedUpdateHistoryId === item.id && updateHistory.length ? (
                              <div className="update-history">
                                {updateHistory.slice().reverse().map((entry, index) => (
                                  <div key={`${entry.updated_at}-${index}`} className="update-history-item">
                                    <div className="update-history-head">
                                      <strong>Update {updateHistory.length - index}</strong>
                                      <span>{entry.updated_at ? new Date(entry.updated_at).toLocaleString() : '—'}</span>
                                    </div>
                                    <div className="update-history-changes">
                                      {(entry.changes || []).map((change) => (
                                        <div key={change.field} className="update-change-row">
                                          <strong>{interactionLabels[change.field] || change.field}</strong>
                                          <span>{renderInteractionValue(change.from)} → {renderInteractionValue(change.to)}</span>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        )
                      })()}
                      </div>
                    </div>
                  ) : null}
                </article>
              ))}
              {visibleInteractionCount < sortedInteractions.length ? (
                <button
                  type="button"
                  className="load-more-btn"
                  onClick={() => setVisibleInteractionCount((count) => count + 5)}
                >
                  Load More
                </button>
              ) : null}
            </div>
          </div>
        </section>

        <aside className="panel assistant-panel">
          <div className="panel-title">
            <div>
              <h2 className="assistant-title"><span className="assistant-logo" aria-hidden="true">✦</span>AI Assistant</h2>
              <span>Log interaction via chat</span>
            </div>
          </div>

          <div className="tool-grid assistant-tools">
            <button type="button" onClick={handleHcpContext}>HCP Context</button>
            <button type="button" onClick={handleNextBestAction}>Next Best</button>
            <button type="button" onClick={handleDraftFollowUp}>Follow-up</button>
          </div>

          <div className="assistant-log" ref={chatLogRef}>
            {chatMessages.map((message, index) => (
              <div key={index} className={`chat-row ${message.role}`}>
                <div className="chat-avatar" aria-hidden="true">
                  {message.role === 'user' ? (
                    '👤'
                  ) : (
                    <span className="chat-ai-star" aria-hidden="true">✦</span>
                  )}
                </div>
                <div className={`chat-bubble ${message.role}`}>
                  {message.content}
                </div>
              </div>
            ))}
            {toolNote ? <div className="tool-note">{toolNote}</div> : null}
          </div>

          <form className="assistant-compose" onSubmit={handleChatSubmit}>
            <input value={chatInput} onChange={(e) => setChatInput(e.target.value)} placeholder="Describe interaction, then log it." />
            <button type="submit" disabled={chatWorking}>
              {chatWorking ? (
                <span className="button-dots" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
              ) : null}
              <span>{chatWorking ? '' : 'Log'}</span>
            </button>
          </form>
        </aside>
      </main>
    </div>
  )
}
