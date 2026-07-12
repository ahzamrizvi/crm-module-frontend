import { configureStore, createAsyncThunk, createSlice } from '@reduxjs/toolkit'

export const API = import.meta.env.VITE_API_URL || 'http://localhost:8000/api'

export const fetchHcps = createAsyncThunk('crm/fetchHcps', async () => {
  const response = await fetch(`${API}/hcps`)
  return response.json()
})

export const fetchInteractions = createAsyncThunk('crm/fetchInteractions', async (hcpId) => {
  const url = hcpId ? `${API}/interactions?hcp_id=${hcpId}` : `${API}/interactions`
  const response = await fetch(url)
  return response.json()
})

export const submitInteraction = createAsyncThunk('crm/submitInteraction', async (payload) => {
  const response = await fetch(`${API}/interactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return response.json()
})

export const runLogInteractionTool = createAsyncThunk('crm/runLogInteractionTool', async (payload) => {
  const response = await fetch(`${API}/tools/log-interaction`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return response.json()
})

export const runEditInteractionTool = createAsyncThunk('crm/runEditInteractionTool', async (payload) => {
  const response = await fetch(`${API}/tools/edit-interaction`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return response.json()
})

export const fetchHcpContext = createAsyncThunk('crm/fetchHcpContext', async (hcpId) => {
  const response = await fetch(`${API}/tools/hcp-context/${hcpId}`)
  return response.json()
})

export const fetchNextBestAction = createAsyncThunk('crm/fetchNextBestAction', async (hcpId) => {
  const response = await fetch(`${API}/tools/next-best-action/${hcpId}`)
  return response.json()
})

export const fetchDraftFollowUp = createAsyncThunk('crm/fetchDraftFollowUp', async (hcpId) => {
  const response = await fetch(`${API}/tools/draft-follow-up/${hcpId}`)
  return response.json()
})

export const sendChat = createAsyncThunk('crm/sendChat', async (payload) => {
  const response = await fetch(`${API}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return response.json()
})

const crmSlice = createSlice({
  name: 'crm',
  initialState: {
    hcps: [],
    interactions: [],
    selectedHcpId: null,
    status: 'idle',
    chatStatus: 'idle',
    chatMessages: [{ role: 'assistant', content: 'Use the chat or form to log a HCP interaction.' }],
    toolStatus: 'idle',
    chatWorking: false,
  },
  reducers: {
    setSelectedHcpId(state, action) {
      state.selectedHcpId = action.payload
    },
    appendChatMessage(state, action) {
      state.chatMessages.push(action.payload)
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchHcps.fulfilled, (state, action) => {
        state.hcps = action.payload
      })
      .addCase(fetchInteractions.fulfilled, (state, action) => {
        state.interactions = action.payload
      })
      .addCase(submitInteraction.fulfilled, (state, action) => {
        state.interactions = [action.payload, ...state.interactions]
      })
      .addCase(sendChat.pending, (state) => {
        state.chatStatus = 'loading'
        state.chatWorking = true
      })
      .addCase(sendChat.fulfilled, (state, action) => {
        state.chatStatus = 'idle'
        state.chatWorking = false
        state.chatMessages.push({ role: 'assistant', content: action.payload.response })
      })
      .addCase(runLogInteractionTool.fulfilled, (state, action) => {
        const nextInteraction = {
          id: action.payload.interaction_id,
          hcp_id: action.payload.hcp_id,
          hcp_name: action.payload.patch?.hcp_name || action.payload.hcp_name,
          summary: action.payload.summary,
          ...(action.payload.patch || {}),
        }
        state.interactions = [nextInteraction, ...state.interactions]
      })
      .addCase(sendChat.rejected, (state) => {
        state.chatStatus = 'error'
        state.chatWorking = false
      })
  },
})

export const { setSelectedHcpId, appendChatMessage } = crmSlice.actions

export const store = configureStore({
  reducer: { crm: crmSlice.reducer },
})
