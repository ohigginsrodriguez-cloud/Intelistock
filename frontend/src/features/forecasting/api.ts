import { api, query } from '@/shared/api/client'
import type { ForecastCatalog, ForecastReadiness, TrainingJob } from '@/shared/api/types'

export type Horizon = '15' | '30'
export type HorizonUnit = 'calendario' | 'operativo'

export const fetchReadiness = (businessId: number, signal?: AbortSignal) =>
  api<ForecastReadiness>(`/ml/estado${query({ negocio_id: businessId })}`, { signal })

export const fetchCatalogForecast = (businessId: number, horizon: Horizon, unit: HorizonUnit, signal?: AbortSignal) =>
  api<ForecastCatalog>(`/ml/predecir-todos${query({
    negocio_id: businessId, horizonte_dias: horizon, unidad_horizonte: unit, limit: 200,
  })}`, { method: 'POST', signal })

export const fetchLatestJob = (businessId: number, signal?: AbortSignal) =>
  api<TrainingJob | null>(`/ml/trabajos${query({ negocio_id: businessId })}`, { signal })

export const requestTraining = (businessId: number) =>
  api<TrainingJob>(`/ml/entrenar${query({ negocio_id: businessId })}`, { method: 'POST' })
