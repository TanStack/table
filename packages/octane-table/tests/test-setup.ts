import { act } from 'octane'
import { afterEach } from 'vitest'

afterEach(() => {
  void act(() => {})
  document.body.replaceChildren()
})
