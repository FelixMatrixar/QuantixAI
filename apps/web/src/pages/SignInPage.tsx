import { SignIn } from '@clerk/clerk-react'

export function SignInPage() {
  return (
    <div className="signin-page">
      <div className="signin-brand">
        <div className="home-q-mark">
          <span className="home-q-mark-letter">Q</span>
        </div>
        <h1 className="signin-title">Qtix AI</h1>
        <p className="signin-sub">Steel takeoffs in two minutes</p>
      </div>
      <SignIn
        routing="virtual"
        appearance={{
          variables: {
            colorPrimary:        '#FF5A1F',
            colorBackground:     '#1c1c20',
            colorInputBackground:'#131316',
            colorInputText:      '#f0f0f2',
            colorText:           '#f0f0f2',
            colorTextSecondary:  '#7a7a8c',
            colorNeutral:        '#2e2e35',
            borderRadius:        '8px',
            fontFamily:          '"Bricolage Grotesque", system-ui, sans-serif',
          },
          elements: {
            card:                        { boxShadow: '0 8px 40px rgba(0,0,0,0.6)', border: '1px solid #2e2e35' },
            headerTitle:                 { display: 'none' },
            headerSubtitle:              { display: 'none' },
            footer:                      { background: '#1c1c20' },
            socialButtonsBlockButton:    { color: '#ffffff' },
            socialButtonsBlockButtonText:{ color: '#ffffff' },
          },
        }}
      />
    </div>
  )
}
