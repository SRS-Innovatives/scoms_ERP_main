/**
 * The small rules inside the SMS, Question Bank and Photo Gallery screens: what a paper looks like when it is
 * shared, how many SMS parts a message costs, how a phone number is hidden in a list, and which pictures
 * can be uploaded.
 */
import { formatPaper, typeLabel } from '../src/modules/questionBank/services/questionBankService';
import { maskPhone, segmentsOf } from '../src/modules/sms/services/smsService';
import { toDataUri } from '../src/modules/gallery/services/galleryService';

const paper = {
  totalMarks: 4,
  questions: [
    { id: 'a', subjectId: 's', chapter: null, topic: null, type: 'MCQ', difficulty: 'EASY', questionText: '2 + 2 = ?', explanation: null, marks: 1, options: ['3', '4', '5'], correctAnswer: '4' },
    { id: 'b', subjectId: 's', chapter: null, topic: null, type: 'SHORT_ANSWER', difficulty: 'HARD', questionText: 'Define gravity.', explanation: null, marks: 3, options: null, correctAnswer: 'A force of attraction' },
  ],
};

test('a shared paper lists the questions with their marks and lettered options, and NO answers', () => {
  const text = formatPaper('Maths', paper, false);
  expect(text).toContain('Maths — Question Paper');
  expect(text).toContain('Total marks: 4');
  expect(text).toContain('1. 2 + 2 = ?  [1 mark]');
  expect(text).toContain('   A. 3');
  expect(text).toContain('   B. 4');
  expect(text).toContain('2. Define gravity.  [3 marks]');
  expect(text).not.toMatch(/Answer:/);
  expect(text).not.toContain('A force of attraction');
});

test('the teacher\'s copy includes the answers', () => {
  const text = formatPaper('Maths', paper, true);
  expect(text).toContain('Answer: 4');
  expect(text).toContain('Answer: A force of attraction');
});

test('question type names are readable', () => {
  expect(typeLabel('MCQ')).toBe('Multiple choice');
  expect(typeLabel('TRUE_FALSE')).toBe('True / False');
  expect(typeLabel('SOMETHING_NEW')).toBe('SOMETHING_NEW');
});

test('SMS parts: 160 characters each', () => {
  expect(segmentsOf('')).toBe(0);
  expect(segmentsOf('x'.repeat(160))).toBe(1);
  expect(segmentsOf('x'.repeat(161))).toBe(2);
  expect(segmentsOf('x'.repeat(320))).toBe(2);
});

test('a phone number in a list shows only its last four digits', () => {
  expect(maskPhone('9876543210')).toBe('••••••3210');
  expect(maskPhone('+91 98765 43210')).toBe('••••••••3210');
  expect(maskPhone('123')).toBe('123');
});

test('photos: JPEG, PNG and WebP become an upload; anything else says why not', () => {
  expect(toDataUri({ base64: 'AAAA', type: 'image/jpeg' })).toEqual({ uri: 'data:image/jpeg;base64,AAAA' });
  expect(toDataUri({ base64: 'AAAA', type: 'IMAGE/PNG' })).toEqual({ uri: 'data:image/png;base64,AAAA' });
  expect(toDataUri({ base64: 'AAAA' })).toEqual({ uri: 'data:image/jpeg;base64,AAAA' }); // the picker omitted the type
  expect(toDataUri({ base64: 'AAAA', type: 'image/webp' })).toEqual({ uri: 'data:image/webp;base64,AAAA' });
  expect(toDataUri({ base64: 'AAAA', type: 'image/gif', fileName: 'party.gif' })).toEqual({ error: 'party.gif is not a JPEG, PNG or WebP picture' });
  expect(toDataUri({ base64: 'AAAA', type: 'image/svg+xml' })).toHaveProperty('error');
  expect(toDataUri({ type: 'image/jpeg' })).toEqual({ error: 'The photo could not be read' });
});
