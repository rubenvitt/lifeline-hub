import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Button, Form } from 'antd';
import { describe, expect, it, vi } from 'vitest';
import { renderMitProviders } from '../test/utils';
import { UPLOAD_MAX_GROESSE } from '../api/upload';
import DateiFeld from './DateiFeld';

/** Formular mit nur dem Dateifeld; `onFinish` belegt, ob abgesendet wurde. */
function Formular({ onFinish, onDateiWahl }: { onFinish: () => void; onDateiWahl?: () => void }) {
  return (
    <Form onFinish={onFinish}>
      <DateiFeld accept=".jpg,.pdf" onDateiWahl={onDateiWahl} />
      <Button htmlType="submit">Senden</Button>
    </Form>
  );
}

function mitGroesse(bytes: number) {
  const f = new File(['x'], 'gross.jpg', { type: 'image/jpeg' });
  Object.defineProperty(f, 'size', { value: bytes });
  return f;
}

describe('DateiFeld (LFH-21)', () => {
  it('setzt accept und nimmt höchstens eine Datei', () => {
    const { container } = renderMitProviders(<Formular onFinish={vi.fn()} />);
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input).toHaveAttribute('accept', '.jpg,.pdf');
    expect(input).not.toHaveAttribute('multiple');
  });

  it('weist eine zu große Datei vor dem Absenden mit dem Server-Wortlaut ab', async () => {
    const onFinish = vi.fn();
    const { container } = renderMitProviders(<Formular onFinish={onFinish} />);
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    await userEvent.upload(input, mitGroesse(UPLOAD_MAX_GROESSE + 1));
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    expect(await screen.findByText('Datei ist zu groß (25 MiB erlaubt)')).toBeInTheDocument();
    expect(onFinish).not.toHaveBeenCalled();
  });

  it('weist einen Dateinamen über 255 Zeichen vor dem Absenden ab (LLH-2188)', async () => {
    const onFinish = vi.fn();
    const { container } = renderMitProviders(<Formular onFinish={onFinish} />);
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    await userEvent.upload(input, new File(['x'], `${'a'.repeat(252)}.jpg`));
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    expect(
      await screen.findByText('Dateiname darf höchstens 255 Zeichen lang sein'),
    ).toBeInTheDocument();
    expect(onFinish).not.toHaveBeenCalled();
  });

  it('lässt 255 Zeichen mit Umlauten durch (gezählt wie der Server)', async () => {
    const onFinish = vi.fn();
    const { container } = renderMitProviders(<Formular onFinish={onFinish} />);
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    await userEvent.upload(input, new File(['x'], `${'ü'.repeat(251)}.jpg`));
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1));
  });

  it('lässt genau 25 MiB durch (der Server prüft mit „>“)', async () => {
    const onFinish = vi.fn();
    const { container } = renderMitProviders(<Formular onFinish={onFinish} />);
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    await userEvent.upload(input, mitGroesse(UPLOAD_MAX_GROESSE));
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1));
  });

  it('verlangt eine Datei', async () => {
    const onFinish = vi.fn();
    renderMitProviders(<Formular onFinish={onFinish} />);
    await userEvent.click(screen.getByRole('button', { name: 'Senden' }));
    expect(await screen.findByText('Datei fehlt')).toBeInTheDocument();
    expect(onFinish).not.toHaveBeenCalled();
  });

  it('meldet eine Dateiwahl, das Entfernen aber nicht', async () => {
    const onDateiWahl = vi.fn();
    const { container } = renderMitProviders(
      <Formular onFinish={vi.fn()} onDateiWahl={onDateiWahl} />,
    );
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    await userEvent.upload(input, new File(['x'], 'dach.jpg'));
    await waitFor(() => expect(onDateiWahl).toHaveBeenCalledTimes(1));
    expect(onDateiWahl.mock.calls[0][0]).toMatchObject({ name: 'dach.jpg' });
    const liste = container.querySelector<HTMLElement>('.ant-upload-list')!;
    await userEvent.click(within(liste).getByRole('button', { name: /remove|entfernen/i }));
    expect(onDateiWahl).toHaveBeenCalledTimes(1);
  });

  it('macht den Dateinamen ohne Vorschau nicht zum Tab-Stopp (LFH-657)', async () => {
    // antd ≥ 6.6.5 gibt dem Namen `role="button"`/`tabIndex` nur mit `onPreview`; ohne
    // Vorschau bediente der Stopp nichts. Wer eine Vorschau anhängt, ändert diese Zusicherung.
    const { container } = renderMitProviders(<Formular onFinish={vi.fn()} />);
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    await userEvent.upload(input, new File(['x'], 'dach.jpg'));
    const liste = container.querySelector<HTMLElement>('.ant-upload-list')!;
    const name = await within(liste).findByTitle('dach.jpg');
    expect(name).not.toHaveAttribute('role');
    expect(name).not.toHaveAttribute('tabindex');
    expect(
      within(liste)
        .getAllByRole('button')
        .map((k) => k.getAttribute('title')),
    ).toEqual([expect.stringMatching(/remove|entfernen/i)]);
  });

  it('markiert „Datei wählen“ als Fokusziel der Erfassungshülle, nicht den versteckten Input', () => {
    // Den Fokus setzt die Hülle (`components/Erfassung.tsx`) beim Öffnen und nach jedem
    // Serien-Speichern; das Feld liefert nur das Ziel. Der Browser-Beleg steht im e2e.
    const { container } = renderMitProviders(<Formular onFinish={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Datei wählen/ })).toHaveAttribute(
      'data-erfassung-fokus',
    );
    expect(container.querySelectorAll('[data-erfassung-fokus]')).toHaveLength(1);
  });
});
