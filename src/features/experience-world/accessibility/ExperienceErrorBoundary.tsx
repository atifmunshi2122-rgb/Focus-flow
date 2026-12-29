import React from 'react';

interface ExperienceErrorBoundaryProps {
  fallback: React.ReactNode;
  onError?: (error: Error) => void;
  children: React.ReactNode;
}

interface ExperienceErrorBoundaryState {
  hasError: boolean;
}

/**
 * Isolates any 3D/WebGL/shader error inside the optional Experience World
 * and cleanly degrades to the existing 2D interface without losing user state.
 */
export class ExperienceErrorBoundary extends React.Component<
  ExperienceErrorBoundaryProps,
  ExperienceErrorBoundaryState
> {
  constructor(props: ExperienceErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ExperienceErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error): void {
    this.props.onError?.(error);
  }

  override render(): React.ReactNode {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}
