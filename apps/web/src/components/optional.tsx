/*
 * Around a part that loads its own file after the page (a page's section,
 * the live updates, the step-up prompt): should that file fail to load (a
 * deploy replaced it and the reload onto the new build declined, or the
 * connection dropped), the part draws nothing instead of taking the whole
 * page to the error screen. `catches` narrows what it swallows; anything
 * else goes on to the boundary above, as before.
 */
import { Component, type ReactNode } from "react";

type Props = {
  children: ReactNode;
  /** Which errors draw nothing; every one when left out. */
  catches?: (error: unknown) => boolean;
  /** Told of an error it caught. */
  onError?: (error: unknown) => void;
};

export class Optional extends Component<
  Props,
  { failed: boolean; error: unknown }
> {
  state = { failed: false, error: undefined as unknown };

  static getDerivedStateFromError(error: unknown) {
    return { failed: true, error };
  }

  componentDidCatch(error: unknown) {
    if (this.props.catches?.(error) ?? true) this.props.onError?.(error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.catches && !this.props.catches(this.state.error))
      throw this.state.error;
    return null;
  }
}
