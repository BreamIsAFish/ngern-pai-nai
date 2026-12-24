import useSkin from './useSkin'
import type { MascotProps } from './skins'

export default function Mascot(props: MascotProps) {
  const { skin } = useSkin()
  const SkinMascot = skin.Mascot
  return <SkinMascot {...props} />
}
