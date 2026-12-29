import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { usePolled } from "@/hooks/use-polled"

const tick = () => act(() => vi.advanceTimersByTimeAsync(1000))

describe("usePolled", () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it("refreshes the loaded value, keeping it through failures", async () => {
    const fetchNext = vi
      .fn<() => Promise<number | null>>()
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce(3)
    const { result } = renderHook(() => usePolled(1, fetchNext, 1000))
    expect(result.current).toBe(1)
    for (const expected of [2, 2, 2, 3]) {
      await tick()
      expect(result.current).toBe(expected)
    }
  })

  it("takes a new loader value", () => {
    const fetchNext = vi.fn<() => Promise<number>>()
    const { result, rerender } = renderHook(
      ({ loaded }) => usePolled(loaded, fetchNext, 1000),
      { initialProps: { loaded: 1 } }
    )
    rerender({ loaded: 5 })
    expect(result.current).toBe(5)
  })

  it("doesn't ask while disabled, hidden or still waiting", async () => {
    const fetchNext = vi.fn(() => new Promise<number>(() => {}))
    const { rerender } = renderHook(
      ({ enabled }) => usePolled(1, fetchNext, 1000, enabled),
      { initialProps: { enabled: false } }
    )
    await tick()
    expect(fetchNext).not.toHaveBeenCalled()

    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true)
    rerender({ enabled: true })
    await tick()
    expect(fetchNext).not.toHaveBeenCalled()

    hidden.mockReturnValue(false)
    await tick()
    await tick()
    expect(fetchNext).toHaveBeenCalledTimes(1)
  })
})
