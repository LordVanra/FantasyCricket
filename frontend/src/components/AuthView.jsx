import React, { useState, useEffect } from 'react';
import api from '../api/api';
import SignupChallenge from './SignupChallenge';
import { useNotify } from '../hooks/useNotify';

const AuthView = ({ authData }) => {
    const [isSignUp, setIsSignUp] = useState(false);
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [siteKey,setSiteKey]=useState(null),[token,setToken]=useState(''),[attempt,setAttempt]=useState(0),[busy,setBusy]=useState(false);
    useEffect(()=>{let stopped=false;api.getAuthConfig().then(c=>{if(!stopped)setSiteKey(c.turnstileSiteKey);}).catch(()=>{});return()=>{stopped=true;};},[]);
    const { notify } = useNotify();

    const handleSubmit = async (e) => {
        e.preventDefault();
        if(busy)return;
        setBusy(true);
        try {
            if (isSignUp) {
                if (password !== confirmPassword) {
                    throw new Error('Passwords do not match!');
                }
                if(!token)throw new Error('Complete the verification challenge.');
                await authData.signUp(username, password, token);
                notify('Account created! You can now Sign In.', 'success');
                setIsSignUp(false); // Switch to sign in view
            } else {
                await authData.signIn(username, password);
            }
        } catch (error) {
            notify(error.message, 'error');
        } finally {setBusy(false);setToken('');setAttempt(n=>n+1);}
    };

    return (
        <section id="auth-view" className="view">
            <div className="auth-card">
                <h2 id="auth-title">{isSignUp ? 'Create Account' : 'Welcome Back'}</h2>
                <form id="auth-form" onSubmit={handleSubmit}>
                    <div className="form-group">
                        <label htmlFor="username">Username</label>
                        <input
                            type="text"
                            id="username" autoComplete="username" minLength={3} maxLength={32}
                            required
                            placeholder="cricket_fan_123"
                            value={username}
                            onChange={(e) => setUsername(e.target.value)}
                        />
                    </div>
                    <div className="form-group">
                        <label htmlFor="password">Password</label>
                        <input
                            type="password"
                            id="password" minLength={8} maxLength={128} autoComplete={isSignUp?'new-password':'current-password'}
                            required
                            placeholder="********"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                        />
                    </div>
                    {isSignUp && (
                        <div className="form-group" id="confirm-password-group">
                            <label htmlFor="confirm-password">Confirm Password</label>
                            <input
                                type="password"
                                id="confirm-password"
                                required
                                placeholder="********"
                                value={confirmPassword}
                                onChange={(e) => setConfirmPassword(e.target.value)}
                            />
                        </div>
                    )}
                    {isSignUp && (siteKey ? <SignupChallenge key={attempt} siteKey={siteKey} onToken={setToken}/> : <p role="status">Account verification is unavailable. Please try again later.</p>)}
                    <button disabled={busy || (isSignUp && (!siteKey || !token))} type="submit" id="auth-submit" className="btn btn-primary">
                        {busy?'Please wait…':isSignUp ? 'Sign Up' : 'Sign In'}
                    </button>
                </form>
                <p className="auth-toggle">
                    <span id="toggle-text">
                        {isSignUp ? 'Already have an account?' : "Don't have an account?"}
                    </span>{' '}
                    <a
                        href="#"
                        id="toggle-auth"
                        onClick={(e) => {
                            e.preventDefault();
                            if(!busy){setToken('');setIsSignUp(!isSignUp);}
                        }}
                    >
                        {isSignUp ? 'Sign In' : 'Sign Up'}
                    </a>
                </p>
            </div>
        </section>
    );
};

export default AuthView;
