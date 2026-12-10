import { useState, type InputHTMLAttributes } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { IconButton } from '@/shared/components/ui/Button'

/** Campo de contraseña con control accesible para mostrar u ocultar. */
export function PasswordInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const [visible, setVisible] = useState(false)
  return (
    <div className="input-group">
      <input {...props} type={visible ? 'text' : 'password'} className="input" style={{ paddingRight: 48 }} />
      <IconButton
        small
        className="input-action"
        label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
        aria-pressed={visible}
        onClick={() => setVisible((value) => !value)}
      >
        {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
      </IconButton>
    </div>
  )
}
