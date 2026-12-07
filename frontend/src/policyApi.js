import { policyApiBase } from './apiUrls.jsx';

export const handbookUrl = `${policyApiBase}/handbook`;
export const maxQuestionLength = 2000;

function errorMessage(status, detail) {
  if (status === 422) {
    return typeof detail === 'string' ? detail : 'Enter a valid policy question and try again.';
  }
  if (status === 503) {
    return 'The policy guide is temporarily unavailable. Please try again in a moment.';
  }
  return 'We couldn’t get an answer right now. Please try again.';
}

function isCitation(citation) {
  return typeof citation?.policy === 'string' && citation.policy.trim().length > 0 &&
    Number.isInteger(citation.page) && citation.page > 0;
}

export async function askPolicy(question) {
  let response;
  try {
    response = await fetch(`${policyApiBase}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch (error) {
    if (error.name === 'TimeoutError') {
      throw new Error('The policy service took too long to respond. Please try again.');
    }
    throw new Error('We couldn’t reach the policy service. Please try again.');
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(errorMessage(response.status, payload?.detail));
  }

  const answer = typeof payload?.answer === 'string' ? payload.answer.trim() : '';
  const citations = Array.isArray(payload?.citations) ? payload.citations.filter(isCitation) : [];
  if (!answer || typeof payload?.abstained !== 'boolean' || (!payload.abstained && !citations.length)) {
    throw new Error('The policy service returned an incomplete answer. Please try again.');
  }

  return { answer, citations, abstained: payload.abstained };
}
