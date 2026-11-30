import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useExistenceCheck } from "./useExistenceCheck";

type Found = { name: string } | null;

function setup(initial: { key: string | null; find: () => Promise<Found> }) {
  return renderHook(
    (props: { key: string | null; find: () => Promise<Found> }) =>
      useExistenceCheck<Found>({
        key: props.key,
        find: props.find,
        taken: (found) => found !== null,
      }),
    { initialProps: initial },
  );
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("useExistenceCheck", () => {
  it("does nothing while there is nothing to check", async () => {
    const find = vi.fn(async (): Promise<Found> => null);
    const { result } = setup({ key: null, find });
    await act(() => wait(600));
    expect(find).not.toHaveBeenCalled();
    expect(result.current.state).toEqual({ status: "idle" });
  });

  it("asks once the key has stayed still, and says the document is free", async () => {
    const find = vi.fn(async (): Promise<Found> => null);
    const { result } = setup({ key: "DNI:1", find });
    expect(result.current.state.status).toBe("idle");
    await waitFor(() => expect(result.current.state.status).toBe("free"));
    expect(find).toHaveBeenCalledTimes(1);
  });

  it("says the document is taken, with what was found", async () => {
    const find = vi.fn(async (): Promise<Found> => ({ name: "Rosa" }));
    const { result } = setup({ key: "DNI:1", find });
    await waitFor(() => expect(result.current.state.status).toBe("taken"));
    expect(result.current.state).toEqual({
      status: "taken",
      result: { name: "Rosa" },
    });
  });

  it("does not ask for a key that changes before it has stayed still", async () => {
    const find = vi.fn(async (): Promise<Found> => null);
    const { rerender } = setup({ key: "PAS:AB1234", find });
    await act(() => wait(200));
    rerender({ key: "PAS:AB12345", find });
    await act(() => wait(200));
    rerender({ key: "PAS:AB123456", find });
    await waitFor(() => expect(find).toHaveBeenCalledTimes(1));
    await act(() => wait(600));
    expect(find).toHaveBeenCalledTimes(1);
  });

  it("remembers an answer: going back to a key already asked about is not asked again", async () => {
    const find = vi.fn(async (): Promise<Found> => null);
    const { result, rerender } = setup({ key: "DNI:1", find });
    await waitFor(() => expect(result.current.state.status).toBe("free"));
    rerender({ key: "DNI:2", find });
    await waitFor(() => expect(find).toHaveBeenCalledTimes(2));
    rerender({ key: "DNI:1", find });
    expect(result.current.state.status).toBe("free");
    await act(() => wait(600));
    expect(find).toHaveBeenCalledTimes(2);
  });

  it("shows a failure and does not remember it, so asking again can work", async () => {
    const find = vi
      .fn<() => Promise<Found>>()
      .mockRejectedValueOnce(new Error("Demasiadas consultas."))
      .mockResolvedValueOnce({ name: "Rosa" });
    const { result } = setup({ key: "DNI:1", find });
    await waitFor(() => expect(result.current.state.status).toBe("failed"));
    expect(result.current.state).toEqual({
      status: "failed",
      message: "Demasiadas consultas.",
    });

    let answer;
    await act(async () => {
      answer = await result.current.check();
    });
    expect(answer).toEqual({ status: "taken", result: { name: "Rosa" } });
    expect(result.current.state.status).toBe("taken");
  });

  it("answers an immediate check from memory when the answer is already known", async () => {
    const find = vi.fn(async (): Promise<Found> => null);
    const { result } = setup({ key: "DNI:1", find });
    await waitFor(() => expect(result.current.state.status).toBe("free"));
    let answer;
    await act(async () => {
      answer = await result.current.check();
    });
    expect(answer).toEqual({ status: "free" });
    expect(find).toHaveBeenCalledTimes(1);
  });

  it("asks right away when checked before the wait is over, and then does not ask again by itself", async () => {
    const find = vi.fn(async (): Promise<Found> => null);
    const { result } = setup({ key: "DNI:1", find });
    let answer;
    await act(async () => {
      answer = await result.current.check();
    });
    expect(answer).toEqual({ status: "free" });
    await act(() => wait(600));
    expect(find).toHaveBeenCalledTimes(1);
  });

  it("shares a question already on its way instead of asking twice", async () => {
    let release!: (value: Found) => void;
    const find = vi.fn(
      () =>
        new Promise<Found>((resolve) => {
          release = resolve;
        }),
    );
    const { result } = setup({ key: "DNI:1", find });
    await waitFor(() => expect(find).toHaveBeenCalledTimes(1));
    expect(result.current.state.status).toBe("checking");

    let answer: unknown;
    act(() => {
      void result.current.check().then((value) => {
        answer = value;
      });
    });
    expect(find).toHaveBeenCalledTimes(1);
    await act(async () => {
      release({ name: "Rosa" });
    });
    await waitFor(() =>
      expect(answer).toEqual({ status: "taken", result: { name: "Rosa" } }),
    );
  });

  it("does not check anything when the key is null", async () => {
    const find = vi.fn(async (): Promise<Found> => null);
    const { result } = setup({ key: null, find });
    let answer;
    await act(async () => {
      answer = await result.current.check();
    });
    expect(answer).toEqual({ status: "idle" });
    expect(find).not.toHaveBeenCalled();
  });
});
