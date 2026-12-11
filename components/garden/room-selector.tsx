'use client';

import { useEffect, useId, useRef } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { GardenRoom } from './rooms';
import styles from './room-selector.module.css';

type RoomSelectorProps = {
  rooms: readonly GardenRoom[];
  currentRoomId: string | null;
  onlineCount?: number | null;
  onJoin: (roomId: string) => void;
  onClose: () => void;
};

export function RoomSelector({ rooms, currentRoomId, onlineCount, onJoin, onClose }: RoomSelectorProps) {
  const t = useTranslations('Garden.rooms');
  const locale = useLocale();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const availableRooms = rooms.filter((room) => room.enabled);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    closeRef.current?.focus();
    return () => dialog.close();
  }, []);

  function close() {
    dialogRef.current?.close();
    onClose();
  }

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <header className={styles.header}>
        <h2 id={titleId}>{t('title')}</h2>
        <button
          ref={closeRef}
          className={styles.close}
          type="button"
          aria-label={t('close')}
          onClick={close}
        >
          <span aria-hidden="true">×</span>
        </button>
      </header>
      <p id={descriptionId} className={styles.description}>{t('description')}</p>
      {availableRooms.length === 0 ? (
        <p className={styles.empty}>{t('empty')}</p>
      ) : (
        <ul className={styles.rooms}>
          {availableRooms.map((room) => {
            const name = locale === 'es' ? room.name_es : room.name_en;
            const current = room.slug === currentRoomId;
            return (
              <li key={room.slug} className={styles.room} aria-current={current ? 'true' : undefined}>
                <div className={styles.roomName}>
                  <span>{name}</span>
                  {current && onlineCount != null && (
                    <span className={styles.presence}>{t('onlineCount', { count: onlineCount })}</span>
                  )}
                </div>
                {current ? (
                  <span className={styles.current}>{t('current')}</span>
                ) : (
                  <button
                    className={styles.join}
                    aria-label={t('join', { name })}
                    type="button"
                    onClick={() => {
                      onJoin(room.slug);
                      close();
                    }}
                  >
                    {t('enter')}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </dialog>
  );
}
