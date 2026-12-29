import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { OrdersPaginationJump } from "../OrdersPaginationJump";

describe("OrdersPaginationJump", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("allows clearing 1 and typing 3 without turning into 13", () => {
    const onPageChange = vi.fn();
    render(<OrdersPaginationJump page={1} totalPages={31} onPageChange={onPageChange} />);

    const input = screen.getByRole("textbox", { name: "Jump to page" });
    expect(input).toHaveValue("1");

    fireEvent.change(input, { target: { value: "" } });
    expect(input).toHaveValue("");

    fireEvent.change(input, { target: { value: "3" } });
    expect(input).toHaveValue("3");

    fireEvent.keyDown(input, { key: "Enter" });
    expect(onPageChange).toHaveBeenCalledWith(3);
  });

  it("auto-jumps after typing a valid page number without pressing Enter", () => {
    vi.useFakeTimers();
    const onPageChange = vi.fn();
    render(<OrdersPaginationJump page={1} totalPages={31} onPageChange={onPageChange} />);

    const input = screen.getByRole("textbox", { name: "Jump to page" });
    fireEvent.change(input, { target: { value: "2" } });
    expect(onPageChange).not.toHaveBeenCalled();

    // Typing a second digit quickly cancels the first jump and targets 23
    fireEvent.change(input, { target: { value: "23" } });
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(onPageChange).toHaveBeenCalledTimes(1);
    expect(onPageChange).toHaveBeenCalledWith(23);
  });

  it("clamps values above totalPages and reverts empty/invalid input on blur", () => {
    const onPageChange = vi.fn();
    render(<OrdersPaginationJump page={2} totalPages={31} onPageChange={onPageChange} />);

    const input = screen.getByRole("textbox", { name: "Jump to page" });

    fireEvent.change(input, { target: { value: "999" } });
    fireEvent.blur(input);
    expect(onPageChange).toHaveBeenCalledWith(31);
    expect(input).toHaveValue("31");

    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);
    expect(input).toHaveValue("2");
  });

  it("restores current page on Escape and syncs when page prop updates", () => {
    const onPageChange = vi.fn();
    const { rerender } = render(
      <OrdersPaginationJump page={4} totalPages={31} onPageChange={onPageChange} />
    );

    const input = screen.getByRole("textbox", { name: "Jump to page" });
    fireEvent.change(input, { target: { value: "12" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input).toHaveValue("4");
    expect(onPageChange).not.toHaveBeenCalled();

    rerender(<OrdersPaginationJump page={5} totalPages={31} onPageChange={onPageChange} />);
    expect(input).toHaveValue("5");
  });
});
