import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '../App';

describe('Kordora v0.2.0 App Shell', () => {
  it('boots with starter songs, switches between Studio and Chord Lab, and toggles Left-Handed mode', async () => {
    render(<App />);

    const starterSongBtn = await screen.findByText('Senja di Ruang Latihan');
    expect(starterSongBtn).toBeInTheDocument();

    // Open starter song in Song Studio
    fireEvent.click(starterSongBtn);
    expect(await screen.findByRole('tab', { name: 'Play' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'AI & Sync' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByText(/Key G/)).toBeInTheDocument();

    // Navigate to Chord & Fret Lab
    fireEvent.click(screen.getByRole('button', { name: 'Chord & Fret Lab' }));
    expect(
      await screen.findByRole('tab', { name: 'Chord & Voicings' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /9 Voicing/ })).toBeInTheDocument();

    // Toggle Left-Handed mode
    fireEvent.click(screen.getByRole('button', { name: /Left-Handed/i }));
    expect(screen.getByText('Left-Handed: ON')).toBeInTheDocument();
  });
});
