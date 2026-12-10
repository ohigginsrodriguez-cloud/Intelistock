import { Monitor, Moon, Sun } from 'lucide-react'
import { useTheme, type ThemePreference } from '@/shared/context/theme'
import { PageHeader } from '@/shared/components/ui/Display'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'

const OPTIONS: { value: ThemePreference; label: string; description: string; icon: React.ReactNode }[] = [
  { value: 'system', label: 'Igual que el dispositivo', description: 'Cambia automáticamente con tu sistema.', icon: <Monitor aria-hidden="true" /> },
  { value: 'light', label: 'Claro', description: 'Fondo claro en todo momento.', icon: <Sun aria-hidden="true" /> },
  { value: 'dark', label: 'Oscuro', description: 'Fondo oscuro para ambientes con poca luz.', icon: <Moon aria-hidden="true" /> },
]

export default function PreferencesPage() {
  useDocumentTitle('Preferencias')
  const { preference, setPreference } = useTheme()
  return (
    <>
      <PageHeader title="Preferencias" description="Ajustes personales de este dispositivo. No afectan a tu negocio ni a otras personas." />
      <section className="card">
        <fieldset className="card-body stack" style={{ border: 0, margin: 0 }}>
          <legend className="field-label" style={{ fontSize: 'var(--text-md)', marginBottom: 'var(--space-3)' }}>Apariencia</legend>
          {OPTIONS.map((option) => (
            <label key={option.value} className="row" style={{ cursor: 'pointer', minHeight: 44 }}>
              <input type="radio" name="tema" value={option.value} checked={preference === option.value}
                onChange={() => setPreference(option.value)} style={{ width: 18, height: 18, accentColor: 'var(--color-primary)' }} />
              <span className="text-secondary" style={{ display: 'inline-flex' }}>{option.icon}</span>
              <span>
                <span style={{ fontWeight: 500 }}>{option.label}</span>
                <span className="text-sm text-muted" style={{ display: 'block' }}>{option.description}</span>
              </span>
            </label>
          ))}
        </fieldset>
      </section>
    </>
  )
}
