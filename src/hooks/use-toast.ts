import { toast as sonnerToast } from 'sonner'

interface ToastProps {
  title?: string
  description?: string
  variant?: 'default' | 'destructive'
}

// Fora do hook de propósito: a mesma função em todo render. Criada dentro do
// hook, ela mudava a cada render — e quem a colocava nas dependências de um
// useEffect (como o lint pede) entrava em loop: busca → setState → render →
// toast novo → efeito de novo. Cada volta validava o token no Sistema 1.
const toast = ({ title, description, variant = 'default' }: ToastProps) => {
  if (variant === 'destructive') {
    sonnerToast.error(title, { description })
  } else {
    sonnerToast.success(title, { description })
  }
}

const RETORNO = { toast } as const

export function useToast() {
  return RETORNO
}
