import { Check } from 'lucide-react'
import { ROTATION_MODE_LABEL, type RotationMode } from './playback'

const modes: RotationMode[] = ['landscape', 'sensor', 'portrait']

export function PlayerRotationMenu({ value, onSelect, onClose }: {
  value: RotationMode | null
  onSelect: (mode: RotationMode) => void
  onClose: () => void
}) {
  return <div className="ink-player-rotation-menu" role="group" aria-label="屏幕方向" onPointerDown={event => event.stopPropagation()}>
    {modes.map(mode => <button type="button" aria-pressed={value === mode} key={mode} onClick={() => {
      onSelect(mode)
      onClose()
    }}>
      <span>{ROTATION_MODE_LABEL[mode]}</span>
      {value === mode && <Check size={15} strokeWidth={2.1} />}
    </button>)}
  </div>
}
